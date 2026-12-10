"use client";

import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";

import {
  createBrowserUrl,
  createGridStores,
  createUrlSync,
  encodeStore,
  matchAppliedView,
  resolveTimeZone,
  getDisplayUrlName,
  getEditUrlParam,
  EDIT_DISPLAY,
  GRID_DISPLAYS,
  listUrlNames,
  isBoardOrderFixed,
  PERSISTED_LAYOUT,
  type BaseGridDef,
  type GridDisplay,
  type GridFunctions,
  type GridRow,
  type GridStatePatch,
  type GridStorage,
  type GridUrl,
  type LayoutPart,
  type LayoutUrl,
  type PageResult,
  type QueryScope,
  type UrlSync,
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

interface GridProviderProps {
  def: BaseGridDef;
  scope?: QueryScope;
  pageSize?: number;
  defaultDisplay?: GridDisplay;
  editable?: string[];
  editLimit?: number;
  timeZone?: string;
  urlPrefix?: string;
  initialState?: GridStatePatch;
  initialPage?: PageResult;
  url?: GridUrl;
  storage?: GridStorage;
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

interface GridSession {
  value: FilterGridContextValue;
  url: GridUrl;
  sync: UrlSync;
}

function resolveGridFunctions(props: FilterGridProviderProps): GridFunctions {
  if (props.server) {
    return props.server;
  }
  return createMemorySource(props.def, props.rows, {
    editable: props.editable,
    editLimit: props.editLimit,
    transitions: props.transitions,
  });
}

function createGridSession(
  props: FilterGridProviderProps,
  timeZone: string,
): GridSession {
  const value = createGridStores(props.def, resolveGridFunctions(props), {
    timeZone,
    holdsAllRows: !props.server,
    scope: props.scope,
    pageSize: props.pageSize,
    initialPage: props.initialPage,
    initialState: props.initialState,
    defaultDisplay: props.defaultDisplay,
    editable: props.editable,
    editLimit: props.editLimit,
    transitions: props.transitions,
    urlPrefix: props.urlPrefix,
    storage: props.storage,
  });
  const { query } = value.state;
  const url =
    props.url ??
    createBrowserUrl(value.meta.source.capabilities, props.urlPrefix ?? "");
  return {
    value,
    url,
    sync: createUrlSync(
      query,
      url,
      props.initialState?.query ? encodeStore(query) : "",
    ),
  };
}

// The rows, the functions and the scope are read once, like the def: a grid whose data or scope changes is a new grid, remounted under a key.
function useGridSession(
  props: FilterGridProviderProps,
  timeZone: string,
): GridSession {
  const [session] = useState(() => createGridSession(props, timeZone));
  return session;
}

// A navigation that moves the query lands on another entry, so the applied view follows it.
function navigateSession({ sync, value }: GridSession, queryString: string) {
  if (sync.navigate(queryString)) {
    const { query, columns, views } = value.state;
    matchAppliedView(query, columns, views, value.storage.ready).catch(
      ignoreFailure,
    );
  }
}

function useUrlSession(session: GridSession): void {
  const { url } = session;
  const { id } = session.value.meta.def;
  // A layout effect runs before any child's effect, so a child that acts on mount finds the real address in the store, not the server's.
  useLayoutEffect(() => {
    session.sync.navigate(url.read());
    PERSISTED_LAYOUT.clearPendingLayout(id);
    const stopSync = session.sync.start();
    const stopUrl = url.subscribe(() => navigateSession(session, url.read()));
    return () => {
      stopUrl();
      stopSync();
    };
  }, [session, url, id]);
}

function useSavedViewsRestore({ value }: GridSession): void {
  const { columns, views, query } = value.state;
  const { storage } = value;
  useEffect(() => {
    matchAppliedView(query, columns, views, storage.ready).catch(ignoreFailure);
  }, [storage, query, columns, views]);
}

// A grid given its own `url` adapter has an address the script cannot read, so it reads none.
function createLayoutUrl(
  props: FilterGridProviderProps,
  { value }: GridSession,
): LayoutUrl | null {
  if (props.url) {
    return null;
  }
  const { def, source, urlPrefix } = value.meta;
  const { query } = value.state;
  return {
    displayName: getDisplayUrlName(urlPrefix),
    defaultDisplay: query.defaultDisplay,
    renderedDisplay: query.getDisplay(),
    displays: GRID_DISPLAYS,
    emptyDisplay: props.initialState?.query
      ? query.getDisplay()
      : query.defaultDisplay,
    editParam: getEditUrlParam(urlPrefix),
    editDisplay: EDIT_DISPLAY,
    names: listUrlNames(source.capabilities, urlPrefix),
    fixedBoardOrder: isBoardOrderFixed(def, query.getQuery(), source),
  };
}

// The script reads only the default local storage: an application's own storage passes its layout as `initialState.layout`.
function listLayoutParts(props: FilterGridProviderProps): LayoutPart[] {
  return props.storage ? [] : ["columns", "sidebar", "row-panel"];
}

export function FilterGridProvider(props: FilterGridProviderProps) {
  const [timeZone] = useState(() => resolveTimeZone(props.timeZone));
  const session = useGridSession(props, timeZone);
  useUrlSession(session);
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
              createLayoutUrl(props, session),
            )}
            nonce={props.nonce}
          />
          {props.children}
        </GridLinkProvider>
      </FormatProvider>
    </FilterGridContext>
  );
}
