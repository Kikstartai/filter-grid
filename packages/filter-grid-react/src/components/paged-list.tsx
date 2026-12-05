"use client";

import { Button } from "@ui-sdk/react/button";
import type { MouseEvent } from "react";

import {
  readRowKey,
  type BaseFieldDef,
  type GridRow,
} from "@kikstart/filter-grid";

import { CardDetails, CardValue } from "./card-list.tsx";
import {
  FeedError,
  FeedNotice,
  isWindowBlank,
  LoadedText,
} from "./feed-notice.tsx";
import type { GridCells } from "./fields.ts";
import { useMessages } from "./messages.tsx";

const NO_CELLS: GridCells = {};

export interface PagedListProps {
  rows: GridRow[];
  fields: BaseFieldDef[];
  cells?: GridCells;
  titleField: string;
  badgeField?: string;
  keyField?: string;
  hasNext: boolean;
  loading: boolean;
  error?: string | null;
  pages?: number;
  nextHref: string | null;
  onLoadMore: () => void;
}

interface PagedCardProps {
  row: GridRow;
  title: BaseFieldDef;
  badge: BaseFieldDef | undefined;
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
  const messages = useMessages();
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
        <bdi>{messages.loadMore}</bdi>
      </Button>
    </div>
  );
}

export function PagedList(props: PagedListProps) {
  const { rows, titleField, badgeField, keyField } = props;
  const title = props.fields.find((field) => field.key === titleField);
  if (isWindowBlank(props) || !title) {
    return <FeedNotice {...props} />;
  }
  const badge = props.fields.find((field) => field.key === badgeField);
  const details = props.fields.filter(
    (field) =>
      field.key !== titleField && field.key !== badgeField && !field.hidden,
  );
  const cells = props.cells ?? NO_CELLS;
  return (
    <section className="qg-paged-list" data-part="paged-list">
      <div className="qg-status">
        <LoadedText
          rows={rows}
          loading={props.loading}
          pages={props.pages}
          error={props.error}
        />
        <FeedError rows={rows} error={props.error} />
      </div>
      <ul className="qg-paged-items" data-part="paged-items">
        {rows.map((row) => (
          <li key={readRowKey({ key: keyField }, row)}>
            <PagedCard
              row={row}
              title={title}
              badge={badge}
              details={details}
              cells={cells}
            />
          </li>
        ))}
      </ul>
      <LoadMore
        hasNext={props.hasNext}
        loading={props.loading}
        nextHref={props.nextHref}
        onLoadMore={props.onLoadMore}
      />
    </section>
  );
}
