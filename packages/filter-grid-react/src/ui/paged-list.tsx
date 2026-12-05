"use client";

import { resolveKeyField } from "@kikstart/filter-grid";

import {
  PagedList as BasePagedList,
  type PagedListProps as BasePagedListProps,
} from "../components/paged-list.tsx";
import { useFormat, useFormatProblem } from "../components/messages.tsx";
import {
  useFilterGridActions,
  useFilterGridMeta,
} from "../provider/filter-grid-context.tsx";
import { nameProblem } from "../provider/filter-grid-format.ts";
import { useGridLayout, useRowsState } from "../provider/filter-grid-hooks.ts";
import { replaceUrlValues, toUrlValues } from "@kikstart/filter-grid";

export type PagedListProps = Pick<
  BasePagedListProps,
  "titleField" | "badgeField" | "cells"
>;

export function PagedList(props: PagedListProps) {
  const { def, source, urlPrefix } = useFilterGridMeta();
  const { loadMore } = useFilterGridActions();
  const format = useFormat();
  const formatProblem = useFormatProblem();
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
          ? formatProblem(nameProblem(format, def, state.error))
          : null
      }
      pages={state.pages}
      nextHref={nextHref}
      onLoadMore={loadMore}
    />
  );
}
