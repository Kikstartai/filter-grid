"use client";

import type { RowWindow } from "./fields.ts";
import { formatLoaded, useLocale, useMessages } from "./messages.tsx";

type NoticeProps = Pick<RowWindow, "rows" | "loading" | "error" | "pages">;

// A refusal after rows were shown keeps them, dimmed as stale: the message goes to the status line and nothing counts them as this query's.
export function isWindowBlank(props: NoticeProps): boolean {
  return props.rows.length === 0;
}

type FeedErrorProps = Pick<RowWindow, "rows" | "error">;

export function FeedError({ rows, error }: FeedErrorProps) {
  if (!error || rows.length === 0) {
    return null;
  }
  return (
    <bdi className="qg-notice-error" role="alert" data-feed-state="error">
      {error}
    </bdi>
  );
}

function isWindowPending(props: Pick<RowWindow, "loading" | "pages">): boolean {
  return props.loading || props.pages === 0;
}

type LoadedTextProps = Pick<RowWindow, "rows" | "loading" | "pages" | "error">;

export function LoadedText({ rows, loading, pages, error }: LoadedTextProps) {
  const messages = useMessages();
  const locale = useLocale();
  if (error) {
    return null;
  }
  if (rows.length === 0 && isWindowPending({ loading, pages })) {
    return null;
  }
  return (
    <bdi data-status="loaded" data-value={rows.length}>
      {formatLoaded(messages, rows.length, pages, locale)}
    </bdi>
  );
}

export function FeedNotice({ loading, error, pages }: NoticeProps) {
  const messages = useMessages();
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
      <p className="qg-notice" data-feed-state="loading">
        <bdi>{messages.loading}</bdi>
      </p>
    );
  }
  return (
    <p className="qg-notice" data-feed-state="empty">
      <bdi>{messages.noRows}</bdi>
    </p>
  );
}
