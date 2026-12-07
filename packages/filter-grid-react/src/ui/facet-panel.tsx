"use client";

import { Button } from "@ui-sdk/react/button";

import {
  formatCount,
  listCountedFacetFields,
  listFacetFields,
  listFieldFilters,
  listFixedValues,
  listKeptValues,
  sumFacetCounts,
} from "@kikstart/filter-grid";

import {
  useFilterGridActions,
  useFilterGridMeta,
} from "../provider/filter-grid-context.tsx";
import {
  useFacetState,
  useFeatures,
  useQueryState,
  useRowsRefused,
} from "../provider/filter-grid-hooks.ts";
import { useFilterOps } from "./field-filter.tsx";
import { useLocale, useFormat } from "./messages.tsx";

export interface FacetPanelProps {
  field: string;
}

interface FacetCountProps {
  count: number | null;
}

function FacetCountText({ count }: FacetCountProps) {
  const locale = useLocale();
  return (
    <bdi className="qg-facet-count" data-facet-count>
      {count === null ? "" : formatCount(count, locale)}
    </bdi>
  );
}

interface FacetNoteProps {
  note: string | null;
}

function FacetNote({ note }: FacetNoteProps) {
  if (!note) {
    return null;
  }
  return (
    <p className="qg-facet-note">
      <bdi>{note}</bdi>
    </p>
  );
}

function toggleValue(values: string[], value: string): string[] {
  return values.includes(value)
    ? values.filter((item) => item !== value)
    : [...values, value];
}

export function FacetPanel({ field: key }: FacetPanelProps) {
  const { def } = useFilterGridMeta();
  const format = useFormat();
  const query = useQueryState();
  const counted =
    useFeatures().facets &&
    listCountedFacetFields(def).some((item) => item.key === key);
  const facets = useFacetState(key);
  const refused = useRowsRefused();
  const { dispatch } = useFilterGridActions();
  const anyOf = useFilterOps(key).find((item) => item.op === "in");
  const field = listFacetFields(def).find((item) => item.key === key);
  if (!field?.options) {
    return null;
  }
  const own = listFieldFilters(query, key);
  const values =
    own.length === 0
      ? []
      : listKeptValues(field, own, listFixedValues(field) ?? []);
  const changeValues = (next: string[]) =>
    dispatch(
      next.length > 0
        ? {
            type: "setFilter",
            filter: { field: key, op: "in", values: next },
            at: 0,
          }
        : { type: "removeFilter", field: key },
    );
  const showCounts = counted && facets.loaded && !refused;
  const counts = facets.result.filter((item) => item.field === key);
  const countOf = (value: string) =>
    counts.find((item) => item.value === value)?.count ?? 0;
  const note = counted ? "following" : "uncounted";
  const disabled = anyOf?.disabled ?? true;
  const reason = anyOf?.reason ?? null;
  const none = values.length === 0;
  return (
    <div
      className="qg-facets"
      role="group"
      aria-label={field.label}
      title={reason ?? undefined}
      data-part="facet-panel"
    >
      <div className="qg-facet-list">
        <div className="qg-facets-title">{field.label}</div>
        <Button
          className="qg-facet"
          data-facet=""
          aria-pressed={none}
          disabled={none}
          onClick={() => changeValues([])}
        >
          <bdi>{format("all")}</bdi>
          <FacetCountText
            count={showCounts ? sumFacetCounts(field, counts) : null}
          />
        </Button>
        {field.options.map((option) => (
          <Button
            key={option.value}
            className="qg-facet"
            data-facet={option.value}
            aria-pressed={values.includes(option.value)}
            disabled={disabled}
            onClick={() => changeValues(toggleValue(values, option.value))}
          >
            <bdi>{option.label}</bdi>
            <FacetCountText count={showCounts ? countOf(option.value) : null} />
          </Button>
        ))}
      </div>
      <FacetNote note={refused ? null : format(`facet-notes.${note}`)} />
    </div>
  );
}
