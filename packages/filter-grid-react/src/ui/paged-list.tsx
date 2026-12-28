"use client";

import { Button } from "@ui-sdk/react/button";
import { useRef, type MouseEvent, type RefObject } from "react";

import {
  canLoadMore,
  readRowKey,
  replaceUrlValues,
  resolveCardContent,
  resolveKeyField,
  toStoreUrlValues,
  type CardContent,
  type GridViewType,
  type QueryStore,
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
  useGridViewType,
  useRowsState,
} from "../provider/filter-grid-hooks.ts";
import {
  CardBadge,
  CardDetails,
  CardValue,
  NO_CELLS,
  type GridCard,
} from "./card-content.tsx";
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

export interface PagedListProps {
  titleField?: string;
  badgeField?: string;
  card?: GridCard;
  cells?: GridCells;
  maxColumns?: number;
}

interface PagedCardProps {
  row: GridRow;
  content: CardContent;
  cells: GridCells;
  card: GridCard | undefined;
}

function PagedCard({ row, content, cells, card: AppCard }: PagedCardProps) {
  const title = <CardValue field={content.title} row={row} cells={cells} />;
  if (AppCard) {
    return (
      <article className="fg-card fg-card-custom">
        <AppCard row={row} title={title} />
      </article>
    );
  }
  return (
    <article className="fg-card">
      <div className="fg-card-head">
        <h3 className="fg-card-title">{title}</h3>
        <CardBadge field={content.badge} row={row} cells={cells} />
      </div>
      <CardDetails row={row} fields={content.details} cells={cells} />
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
  cells = NO_CELLS,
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
  if (isWindowBlank(feed)) {
    return <FeedNotice {...feed} />;
  }
  const content = resolveCardContent(def, { titleField, badgeField });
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
            <PagedCard card={card} row={row} content={content} cells={cells} />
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
