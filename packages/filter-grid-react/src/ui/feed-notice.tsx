"use client";

import { formatLoaded } from "@kikstart/filter-grid/messages";
import { Button } from "@ui-sdk/react/button";
import type { RowWindow } from "./fields.ts";
import { LoadingDots } from "./loading-dots.tsx";
import { useFormat } from "./messages.tsx";

type NoticeProps = Pick<RowWindow, "rows" | "loading" | "error" | "pages">;

// A refusal after rows were shown keeps them, dimmed as stale: the message goes to the status line and nothing counts them as this query's.
export function isWindowBlank(props: NoticeProps): boolean {
  return props.rows.length === 0;
}

type FeedErrorProps = Pick<RowWindow, "rows" | "error" | "onRetry">;

export function FeedError({ rows, error, onRetry }: FeedErrorProps) {
  if (!error || rows.length === 0) {
    return null;
  }
  return (
    <>
      <bdi className="qg-notice-error" role="alert" data-feed-state="error">
        {error}
      </bdi>
      <FeedRetry onRetry={onRetry} />
    </>
  );
}

function FeedRetry({ onRetry }: Pick<RowWindow, "onRetry">) {
  const format = useFormat();
  if (!onRetry) {
    return null;
  }
  return (
    <Button data-feed-retry onClick={onRetry}>
      <bdi>{format("load-more")}</bdi>
    </Button>
  );
}

function isWindowPending(props: Pick<RowWindow, "loading" | "pages">): boolean {
  return props.loading || props.pages === 0;
}

type LoadedTextProps = Pick<RowWindow, "rows" | "loading" | "pages" | "error">;

export function LoadedText({ rows, loading, pages, error }: LoadedTextProps) {
  const format = useFormat();
  if (error) {
    return null;
  }
  if (rows.length === 0 && isWindowPending({ loading, pages })) {
    return null;
  }
  return (
    <bdi data-status="loaded" data-value={rows.length}>
      {formatLoaded(format, rows.length, pages)}
    </bdi>
  );
}

export function FeedNotice({ loading, error, pages }: NoticeProps) {
  const format = useFormat();
  if (error) {
    return (
      <p
        className="qg-notice qg-notice-error"
        role="alert"
        data-feed-state="error"
      >
        <bdi>{error}</bdi>
      </p>
    );
  }
  if (isWindowPending({ loading, pages })) {
    return (
      <div className="qg-notice-loading" data-feed-state="loading">
        <LoadingDots label={format("loading")} />
      </div>
    );
  }
  return (
    <p className="qg-notice" data-feed-state="empty">
      <bdi>{format("no-rows")}</bdi>
    </p>
  );
}
