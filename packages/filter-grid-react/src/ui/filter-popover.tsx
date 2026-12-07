"use client";

import { PopoverTitle } from "@ui-sdk/react/popover";

import {
  isFilterOffered,
  type BaseFieldDef,
  type GridFilter,
} from "@kikstart/filter-grid";

import { useFilterGridMeta } from "../provider/filter-grid-context.tsx";
import { FieldFilter } from "./field-filter.tsx";
import { ReasonDisplayContext } from "./field-frame.tsx";
import { useFormat } from "./messages.tsx";

interface FilterPopoverBodyProps {
  field: BaseFieldDef | undefined;
  filter: GridFilter | undefined;
}

interface FilterPopoverTitleProps {
  filter: GridFilter;
}

function FilterPopoverTitle({ filter }: FilterPopoverTitleProps) {
  const format = useFormat();
  return (
    <PopoverTitle className="qg-popover-title">
      <bdi>{format("filter-field", { label: filter.label })}</bdi>
    </PopoverTitle>
  );
}

export function FilterPopoverBody({ field, filter }: FilterPopoverBodyProps) {
  const { source } = useFilterGridMeta();
  if (!field || !filter) {
    return null;
  }
  if (!isFilterOffered(field, source.features, filter)) {
    return <FilterPopoverTitle filter={filter} />;
  }
  return (
    <ReasonDisplayContext value={true}>
      <FieldFilter
        field={field}
        def={filter}
        head={<FilterPopoverTitle filter={filter} />}
      />
    </ReasonDisplayContext>
  );
}
