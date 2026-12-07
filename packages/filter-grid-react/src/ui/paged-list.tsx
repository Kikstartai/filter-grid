"use client";

import { Button } from "@ui-sdk/react/button";
import type { MouseEvent } from "react";

import {
  getField,
  readRowKey,
  replaceUrlValues,
  resolveKeyField,
  toUrlValues,
  type BaseFieldDef,
  type BaseGridDef,
  type DataSourceCapabilities,
  type GridLayout,
  type GridRow,
  type RowsState,
} from "@kikstart/filter-grid";

import {
  useFilterGridActions,
  useFilterGridMeta,
  useFilterGridState,
} from "../provider/filter-grid-context.tsx";
import {
  useFormatGridProblem,
  useGridLayout,
  useRowsState,
} from "../provider/filter-grid-hooks.ts";
import { CardDetails, CardValue } from "./card-list.tsx";
import {
  FeedError,
  FeedNotice,
  isWindowBlank,
  LoadedText,
} from "./feed-notice.tsx";
import type { GridCells } from "./fields.ts";
import { useFormat } from "./messages.tsx";
import { toRowWindow } from "./use-grid-feed.ts";

const NO_CELLS: GridCells = {};

export interface PagedListProps {
  cells?: GridCells;
  titleField: string;
  badgeField?: string;
}

interface PagedCardProps {
  row: GridRow;
  title: BaseFieldDef;
  badge: BaseFieldDef | null;
  details: BaseFieldDef[];
  cells: GridCells;
}

function PagedCardBadge({
  row,
  badge,
  cells,
}: Pick<PagedCardProps, "row" | "badge" | "cells">) {
  if (!badge) {
    return null;
  }
  return (
    <span className="qg-badge" data-value={String(row[badge.key] ?? "")}>
      <CardValue field={badge} row={row} cells={cells} />
    </span>
  );
}

function PagedCard({ row, title, badge, details, cells }: PagedCardProps) {
  return (
    <article className="qg-card">
      <div className="qg-card-head">
        <h3 className="qg-card-title">
          <CardValue field={title} row={row} cells={cells} />
        </h3>
        <PagedCardBadge row={row} badge={badge} cells={cells} />
      </div>
      <CardDetails row={row} fields={details} cells={cells} />
    </article>
  );
}

interface LoadMoreProps {
  hasNext: boolean;
  loading: boolean;
  nextHref: string | null;
  onLoadMore: () => void;
}

function LoadMore({ hasNext, loading, nextHref, onLoadMore }: LoadMoreProps) {
  const format = useFormat();
  if (!hasNext || nextHref === null) {
    return null;
  }
  return (
    <div className="qg-paged-more">
      <Button
        data-load-more
        render={<a href={nextHref} rel="next" />}
        disabled={loading}
        focusableWhenDisabled
        aria-busy={loading || undefined}
        onClick={(event: MouseEvent) => {
          event.preventDefault();
          onLoadMore();
        }}
      >
        <bdi>{format("load-more")}</bdi>
      </Button>
    </div>
  );
}

interface NextHrefInput {
  def: BaseGridDef;
  capabilities: DataSourceCapabilities;
  urlPrefix: string;
  state: RowsState;
  layout: GridLayout;
  defaultLayout: GridLayout;
}

function toNextHref({
  def,
  capabilities,
  urlPrefix,
  state,
  layout,
  defaultLayout,
}: NextHrefInput): string | null {
  if (state.nextCursor === null) {
    return null;
  }
  return `?${replaceUrlValues(
    "",
    capabilities,
    urlPrefix,
    toUrlValues(
      def,
      capabilities,
      {
        query: { ...state.query, cursor: state.nextCursor },
        layout,
        edit: false,
      },
      urlPrefix,
      defaultLayout,
    ),
  )}`;
}

export function PagedList({ titleField, badgeField, cells }: PagedListProps) {
  const { def, source, urlPrefix } = useFilterGridMeta();
  const { loadMore } = useFilterGridActions();
  const formatGridProblem = useFormatGridProblem();
  const state = useRowsState();
  const layout = useGridLayout();
  const { defaultLayout } = useFilterGridState().query;
  const nextHref = toNextHref({
    def,
    capabilities: source.capabilities,
    urlPrefix,
    state,
    layout,
    defaultLayout,
  });
  const feed = toRowWindow(state, loadMore, formatGridProblem);
  const { rows, hasNext } = feed;
  const keyField = resolveKeyField(def);
  const title = getField(def, titleField);
  if (isWindowBlank(feed) || !title) {
    return <FeedNotice {...feed} />;
  }
  const badge = badgeField ? getField(def, badgeField) : null;
  const details = def.fields.filter(
    (field) =>
      field.key !== titleField && field.key !== badgeField && !field.hidden,
  );
  const shownCells = cells ?? NO_CELLS;
  return (
    <section className="qg-paged-list" data-part="paged-list">
      <div className="qg-status">
        <LoadedText
          rows={rows}
          loading={feed.loading}
          pages={feed.pages}
          error={feed.error}
        />
        <FeedError rows={rows} error={feed.error} />
      </div>
      <ul className="qg-paged-items" data-part="paged-items">
        {rows.map((row) => (
          <li key={readRowKey({ key: keyField }, row)}>
            <PagedCard
              row={row}
              title={title}
              badge={badge}
              details={details}
              cells={shownCells}
            />
          </li>
        ))}
      </ul>
      <LoadMore
        hasNext={hasNext}
        loading={feed.loading}
        nextHref={nextHref}
        onLoadMore={loadMore}
      />
    </section>
  );
}
