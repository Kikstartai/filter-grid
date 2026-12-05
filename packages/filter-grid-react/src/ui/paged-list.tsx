"use client";

import { resolveKeyField } from "@kikstart/filter-grid";

import {
  PagedList as BasePagedList,
  type PagedListProps as BasePagedListProps,
} from "../components/paged-list.tsx";
import { useLocale, useMessages } from "../components/messages.tsx";
import {
  useFilterGridActions,
  useFilterGridMeta,
} from "../react/filter-grid-context.tsx";
import { formatGridProblem } from "../react/filter-grid-format.ts";
import { useGridLayout, useRowsState } from "../react/filter-grid-hooks.ts";
import { replaceUrlValues, toUrlValues } from "../react/url-state.ts";

export type PagedListProps = Pick<
  BasePagedListProps,
  "titleField" | "badgeField" | "cells"
>;

export function PagedList(props: PagedListProps) {
  const { def, source, urlPrefix } = useFilterGridMeta();
  const { loadMore } = useFilterGridActions();
  const messages = useMessages();
  const locale = useLocale();
  const state = useRowsState();
  const layout = useGridLayout();
  const nextHref =
    state.nextCursor === null
      ? null
      : `?${replaceUrlValues(
          "",
          source.capabilities,
          urlPrefix,
          toUrlValues(
            def,
            source.capabilities,
            {
              query: { ...state.query, cursor: state.nextCursor },
              layout,
              edit: false,
            },
            urlPrefix,
          ),
        )}`;
  return (
    <BasePagedList
      {...props}
      rows={state.rows}
      fields={def.fields}
      keyField={resolveKeyField(def)}
      hasNext={state.hasNext}
      loading={state.status === "loading"}
      error={
        state.error
          ? formatGridProblem(messages, def, state.error, locale)
          : null
      }
      pages={state.pages}
      nextHref={nextHref}
      onLoadMore={loadMore}
    />
  );
}
