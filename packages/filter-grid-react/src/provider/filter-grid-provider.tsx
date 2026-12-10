"use client";

import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";

import {
  createBrowserUrl,
  createGridStores,
  matchAppliedView,
  resolveTimeZone,
  type GridFunctions,
  type GridRow,
  type PageResult,
  type QueryScope,
  type ViewPersistence,
  type BaseGridDef,
  type GridLayout,
  type LayoutPart,
  type LayoutUrl,
  type ColumnPersistence,
  type PanelPersistence,
  type RowPanelPersistence,
  getLayoutUrlName,
  GRID_LAYOUTS,
  isBoardOrderFixed,
  PERSISTED_LAYOUT,
} from "@kikstart/filter-grid";
import type { PartialMessages } from "@kikstart/filter-grid/messages";
import { createMemorySource } from "@kikstart/filter-grid/memory";

import { FormatProvider } from "../ui/messages.tsx";
import { GridLinkProvider, type GridLink } from "../ui/grid-link.tsx";
import { createLayoutPlan, LayoutScript } from "../ui/layout-script.tsx";
import {
  FilterGridContext,
  type FilterGridContextValue,
} from "./filter-grid-context.tsx";
import { ignoreFailure } from "../ui/ignore-failure.ts";
import { normalizeQueryString } from "@kikstart/filter-grid";
import {
  createUrlSync,
  type UrlSync,
  type UrlWriter,
} from "@kikstart/filter-grid";

interface GridProviderProps {
  def: BaseGridDef;
  scope?: QueryScope;
  pageSize?: number;
  defaultLayout?: GridLayout;
  editable?: string[];
  editLimit?: number;
  timeZone?: string;
  urlPrefix?: string;
  queryString?: string;
  initialPage?: PageResult;
  columnPersistence?: ColumnPersistence;
  viewPersistence?: ViewPersistence;
  sidebarPersistence?: PanelPersistence;
  rowPanelPersistence?: RowPanelPersistence;
  messages?: PartialMessages;
  link?: GridLink;
  locale?: string;
  currency?: string;
  nonce?: string;
  children: ReactNode;
}

export interface ClientGridProps extends GridProviderProps {
  rows: GridRow[] | Promise<GridRow[]>;
  transitions?: [string, string][];
  server?: never;
}

export interface ServerGridProps extends GridProviderProps {
  server: GridFunctions;
  rows?: never;
  transitions?: never;
}

export type FilterGridProviderProps = ClientGridProps | ServerGridProps;

export type StaticFilterGridProviderProps = FilterGridProviderProps & {
  queryString: string;
};

interface GridSession {
  value: FilterGridContextValue;
  sync: UrlSync;
}

function listGridFunctions(props: FilterGridProviderProps): GridFunctions {
  if (props.server) {
    return props.server;
  }
  return createMemorySource(props.def, props.rows, {
    editable: props.editable,
    editLimit: props.editLimit,
    transitions: props.transitions,
  });
}

function createGridValue(
  props: FilterGridProviderProps,
  timeZone: string,
): FilterGridContextValue {
  return createGridStores(props.def, listGridFunctions(props), {
    queryString: props.queryString ?? "",
    timeZone,
    holdsAllRows: !props.server,
    scope: props.scope,
    pageSize: props.pageSize,
    initialPage: props.initialPage,
    defaultLayout: props.defaultLayout,
    editable: props.editable,
    editLimit: props.editLimit,
    transitions: props.transitions,
    urlPrefix: props.urlPrefix,
    columnPersistence: props.columnPersistence,
    viewPersistence: props.viewPersistence,
    sidebarPersistence: props.sidebarPersistence,
    rowPanelPersistence: props.rowPanelPersistence,
  });
}

// The rows, the functions and the scope are read once, like the def: a grid whose data or scope changes is a new grid, remounted under a key.
function useGridValue(
  props: FilterGridProviderProps,
  timeZone: string,
): FilterGridContextValue {
  const [value] = useState(() => createGridValue(props, timeZone));
  return value;
}

function useGridSession(
  props: FilterGridProviderProps,
  value: FilterGridContextValue,
  write: UrlWriter,
): GridSession {
  const [sync] = useState(() =>
    createUrlSync(value.state.query, write, props.urlPrefix ?? ""),
  );
  return { value, sync };
}

// A navigation that moves the query lands on another entry, so the applied view follows it.
function navigateSession({ sync, value }: GridSession, queryString: string) {
  if (sync.navigate(queryString)) {
    const { query, columns, views } = value.state;
    matchAppliedView(query, columns, views).catch(ignoreFailure);
  }
}

function useSavedViewsRestore({ value }: GridSession): void {
  const { columns, views, query, sidebar, rowPanel } = value.state;

  useEffect(() => {
    matchAppliedView(query, columns, views).catch(ignoreFailure);
    sidebar.restore().catch(ignoreFailure);
    rowPanel.restore().catch(ignoreFailure);
  }, [query, columns, views, sidebar, rowPanel]);
}

function createLayoutUrl({ value }: GridSession): LayoutUrl {
  const { def, source, urlPrefix } = value.meta;
  const { query } = value.state;
  return {
    layoutName: getLayoutUrlName(urlPrefix),
    defaultLayout: query.defaultLayout,
    renderedLayout: query.getLayout(),
    layouts: GRID_LAYOUTS,
    fixedBoardOrder: isBoardOrderFixed(def, query.getQuery(), source),
  };
}

function listLayoutParts(props: FilterGridProviderProps): LayoutPart[] {
  const local: [LayoutPart, unknown][] = [
    ["columns", props.columnPersistence],
    ["sidebar", props.sidebarPersistence],
    ["row-panel", props.rowPanelPersistence],
  ];
  return local.flatMap(([part, given]) => (given ? [] : [part]));
}

export function FilterGridProvider(props: FilterGridProviderProps) {
  const prefix = props.urlPrefix ?? "";
  const [timeZone] = useState(() => resolveTimeZone(props.timeZone));
  const value = useGridValue(props, timeZone);
  const [url] = useState(() =>
    createBrowserUrl(value.meta.source.capabilities, prefix),
  );
  const session = useGridSession(props, value, url.write);

  // A layout effect runs before any child's effect, so a child that acts on mount finds the real address in the store, not the server's.
  useLayoutEffect(() => {
    const { sync } = session;
    sync.navigate(url.read());
    PERSISTED_LAYOUT.clearPendingLayout(props.def.id);
    const stopSync = sync.start();
    const stopUrl = url.subscribe(() => navigateSession(session, url.read()));
    return () => {
      stopUrl();
      stopSync();
    };
  }, [session, url, props.def.id]);
  useSavedViewsRestore(session);

  return (
    <FilterGridContext value={session.value}>
      <FormatProvider
        messages={props.messages}
        locale={props.locale}
        currency={props.currency}
        timeZone={timeZone}
      >
        <GridLinkProvider link={props.link}>
          <LayoutScript
            plan={createLayoutPlan(
              props.def,
              listLayoutParts(props),
              createLayoutUrl(session),
            )}
            nonce={props.nonce}
          />
          {props.children}
        </GridLinkProvider>
      </FormatProvider>
    </FilterGridContext>
  );
}

export function StaticFilterGridProvider(props: StaticFilterGridProviderProps) {
  const [timeZone] = useState(() => resolveTimeZone(props.timeZone));
  const value = useGridValue(props, timeZone);
  const queryString = normalizeQueryString(
    value.meta.source.capabilities,
    props.queryString,
    props.urlPrefix ?? "",
  );
  const session = useGridSession(props, value, ignoreFailure);
  useEffect(() => {
    navigateSession(session, queryString);
  }, [session, queryString]);
  useSavedViewsRestore(session);

  return (
    <FilterGridContext value={session.value}>
      <FormatProvider
        messages={props.messages}
        locale={props.locale}
        currency={props.currency}
        timeZone={timeZone}
      >
        <GridLinkProvider link={props.link}>
          <LayoutScript
            plan={createLayoutPlan(props.def, listLayoutParts(props), null)}
            nonce={props.nonce}
          />
          {props.children}
        </GridLinkProvider>
      </FormatProvider>
    </FilterGridContext>
  );
}
