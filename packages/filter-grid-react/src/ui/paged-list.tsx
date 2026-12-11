"use client";

import { Button } from "@ui-sdk/react/button";
import { useRef, type MouseEvent, type RefObject } from "react";

import {
  canLoadMore,
  getField,
  readRowKey,
  replaceUrlValues,
  resolveKeyField,
  toStoreUrlValues,
  type BaseFieldDef,
  type GridViewType,
  type QueryStore,
  type GridRow,
  type RowsState,
  getFieldValue,
} from "@kikstart/filter-grid";

import {
  useFilterGridActions,
  useFilterGridMeta,
  useFilterGridState,
} from "../provider/filter-grid-context.tsx";
import {
  useFormatGridProblem,
  useGridViewType,
  useRowsState,
} from "../provider/filter-grid-hooks.ts";
import {
  CardDetails,
  CardValue,
  NO_CELLS,
  type GridCard,
} from "./card-list.tsx";
import {
  FeedError,
  FeedNotice,
  isWindowBlank,
  LoadedStatus,
} from "./feed-notice.tsx";
import type { GridCells } from "./fields.ts";
import { useLoadNearEnd } from "./load-near-end.ts";
import { useFormat } from "./messages.tsx";
import { toRowWindow } from "./use-grid-feed.ts";

interface PagedListBaseProps {
  cells?: GridCells;
  titleField: string;
  maxColumns?: number;
}

interface DefaultPagedListProps extends PagedListBaseProps {
  card?: undefined;
  badgeField: string;
}

interface CustomPagedListProps extends PagedListBaseProps {
  card: GridCard;
  badgeField?: string;
}

export type PagedListProps = DefaultPagedListProps | CustomPagedListProps;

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
    <span
      className="fg-badge"
      data-value={String(getFieldValue(badge, row) ?? "")}
    >
      <CardValue field={badge} row={row} cells={cells} />
    </span>
  );
}

function PagedCard({ row, title, badge, details, cells }: PagedCardProps) {
  return (
    <article className="fg-card">
      <div className="fg-card-head">
        <h3 className="fg-card-title">
          <CardValue field={title} row={row} cells={cells} />
        </h3>
        <PagedCardBadge row={row} badge={badge} cells={cells} />
      </div>
      <CardDetails row={row} fields={details} cells={cells} />
    </article>
  );
}

interface PagedCardChoiceProps extends PagedCardProps {
  card: GridCard | undefined;
}

function PagedCardChoice({ card: AppCard, ...props }: PagedCardChoiceProps) {
  if (!AppCard) {
    return <PagedCard {...props} />;
  }
  const { row, title, cells } = props;
  return (
    <article className="fg-card fg-card-custom">
      <AppCard
        row={row}
        title={<CardValue field={title} row={row} cells={cells} />}
      />
    </article>
  );
}

interface LoadMoreProps {
  hasNext: boolean;
  loading: boolean;
  nextHref: string | null;
  onLoadMore: () => void;
  ref: RefObject<HTMLDivElement | null>;
}

function LoadMore({
  hasNext,
  loading,
  nextHref,
  onLoadMore,
  ref,
}: LoadMoreProps) {
  const format = useFormat();
  if (!hasNext || nextHref === null) {
    return null;
  }
  return (
    <div className="fg-paged-more" ref={ref}>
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
  query: QueryStore;
  urlPrefix: string;
  state: RowsState;
  viewType: GridViewType;
}

function toNextHref({
  query,
  urlPrefix,
  state,
  viewType,
}: NextHrefInput): string | null {
  if (state.nextCursor === null) {
    return null;
  }
  return `?${replaceUrlValues(
    "",
    query.capabilities,
    urlPrefix,
    toStoreUrlValues(query, urlPrefix, {
      query: { ...state.query, cursor: state.nextCursor },
      viewType,
      edit: false,
      row: null,
    }),
  )}`;
}

function toItemsStyle(maxColumns: number | undefined) {
  if (maxColumns === undefined || !Number.isFinite(maxColumns)) {
    return undefined;
  }
  const columns = Math.max(1, Math.floor(maxColumns));
  const track = `calc((100% - ${columns - 1} * var(--ui-spacing) * 2) / ${columns})`;
  return {
    gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, max(16rem, ${track})), 1fr))`,
  };
}

export function PagedList({
  titleField,
  badgeField,
  maxColumns,
  cells,
  card,
}: PagedListProps) {
  const { def, urlPrefix } = useFilterGridMeta();
  const { loadMore, retryMore } = useFilterGridActions();
  const formatGridProblem = useFormatGridProblem();
  const state = useRowsState();
  const viewType = useGridViewType();
  const { query } = useFilterGridState();
  const nextHref = toNextHref({ query, urlPrefix, state, viewType });
  const feed = toRowWindow(state, loadMore, formatGridProblem, retryMore);
  const more = useRef<HTMLDivElement | null>(null);
  useLoadNearEnd(more, canLoadMore(state) ? state.pages : null, loadMore);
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
    <section className="fg-paged-list" data-part="paged-list">
      <div className="fg-status">
        <LoadedStatus
          rows={rows}
          loading={feed.loading}
          pages={feed.pages}
          error={feed.error}
        />
        <FeedError rows={rows} error={feed.error} />
      </div>
      <ul
        className="fg-paged-items"
        data-part="paged-items"
        style={toItemsStyle(maxColumns)}
      >
        {rows.map((row) => (
          <li key={readRowKey({ key: keyField }, row)}>
            <PagedCardChoice
              card={card}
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
        onLoadMore={feed.onRetry ?? loadMore}
        ref={more}
      />
    </section>
  );
}
