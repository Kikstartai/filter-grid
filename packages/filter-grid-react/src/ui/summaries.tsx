"use client";

import {
  getField,
  listFieldFilters,
  listTotalFields,
  listKeptValues,
  listFixedValues,
} from "@kikstart/filter-grid";

import {
  CountDisplay as BaseCountDisplay,
  TotalFooter as BaseTotalFooter,
  type TotalCell,
} from "../components/count-display.tsx";
import { FacetPanel as BaseFacetPanel } from "../components/facet-panel.tsx";
import { useFormat, useFormatProblem } from "../components/messages.tsx";
import {
  LayoutSwitch as BaseLayoutSwitch,
  type LayoutOption as BaseLayoutOption,
} from "../components/layout-switch.tsx";
import type { GridLayout } from "@kikstart/filter-grid";
import { nameProblem } from "../provider/filter-grid-format.ts";
import {
  useCountState,
  useFacetState,
  useGridLayout,
  useEditLock,
  useFeatures,
  useQueryState,
  useRowsState,
  useTotalState,
} from "../provider/filter-grid-hooks.ts";
import {
  useFilterGridActions,
  useFilterGridMeta,
} from "../provider/filter-grid-context.tsx";
import { useFilterOps } from "./filters.tsx";

// The grid says a refused query once, beside its rows; a summary of it would claim results it does not have.
function useRowsRefused(): boolean {
  return useRowsState().status === "error";
}

export function CountDisplay() {
  const refused = useRowsRefused();
  if (!useFeatures().count) {
    return null;
  }
  if (refused) {
    return null;
  }
  return <BoundCountDisplay />;
}

function BoundCountDisplay() {
  const { requestExact } = useFilterGridActions();
  const state = useCountState();
  return (
    <BaseCountDisplay
      status={state.status}
      value={state.result}
      onRequestExact={requestExact}
    />
  );
}

export function useTotalCells(): TotalCell[] {
  const { def } = useFilterGridMeta();
  const format = useFormat();
  const formatProblem = useFormatProblem();
  const state = useTotalState();
  const refused = useRowsRefused();
  if (!useFeatures().totals) {
    return [];
  }
  if (refused) {
    return [];
  }
  return listTotalFields(def).map((field): TotalCell => {
    const result = state.result.find((item) => item.field === field.key);
    const refused = result && !result.available ? result : null;
    const problem = state.error ?? refused;
    return {
      field,
      value: result?.available ? result : null,
      reason: problem ? formatProblem(nameProblem(format, def, problem)) : null,
    };
  });
}

export function TotalFooter() {
  const totals = useTotalCells();
  if (totals.length === 0) {
    return null;
  }
  return <BaseTotalFooter totals={totals} />;
}

export interface FacetPanelProps {
  field: string;
}

export function FacetPanel({ field: key }: FacetPanelProps) {
  const { def } = useFilterGridMeta();
  const format = useFormat();
  const query = useQueryState();
  const counted = useFeatures().facets;
  const facets = useFacetState();
  const refused = useRowsRefused();
  const { dispatch } = useFilterGridActions();
  const anyOf = useFilterOps(key).find((item) => item.op === "in");
  const field = getField(def, key);
  if (!field?.options) {
    return null;
  }
  const own = listFieldFilters(query, key);
  const equals = {
    values:
      own.length === 0
        ? []
        : listKeptValues(field, own, listFixedValues(field) ?? []),
    multiple: true,
    onValuesChange: (values: string[]) =>
      dispatch(
        values.length > 0
          ? {
              type: "setFilter",
              filter: { field: key, op: "in", values },
              at: 0,
            }
          : { type: "removeFilter", field: key },
      ),
  };
  const showCounts = counted && facets.loaded && !refused;
  const counts = facets.result.filter((item) => item.field === key);
  const countOf = (value: string) =>
    counts.find((item) => item.value === value)?.count ?? 0;
  const note = counted ? "following" : "uncounted";
  return (
    <BaseFacetPanel
      label={field.label}
      options={field.options.map((option) => ({
        ...option,
        count: showCounts ? countOf(option.value) : null,
      }))}
      {...equals}
      total={
        showCounts ? counts.reduce((sum, facet) => sum + facet.count, 0) : null
      }
      note={refused ? null : format(`facet-notes.${note}`)}
      disabled={anyOf?.disabled ?? true}
      reason={anyOf?.reason ?? null}
    />
  );
}

export type LayoutOption = BaseLayoutOption<GridLayout>;

export interface LayoutSwitchProps {
  layouts: LayoutOption[];
}

export function LayoutSwitch({ layouts }: LayoutSwitchProps) {
  const { setLayout } = useFilterGridActions();
  const locked = useEditLock();
  return (
    <BaseLayoutSwitch
      layouts={layouts}
      value={useGridLayout()}
      onValueChange={setLayout}
      disabled={locked !== null}
      reason={locked}
    />
  );
}
