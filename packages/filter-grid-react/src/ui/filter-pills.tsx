"use client";

import { Button } from "@ui-sdk/react/button";
import {
  createPopoverController,
  Popover,
  PopoverContent,
  PopoverTrigger,
  type PopoverController,
} from "@ui-sdk/react/popover";
import { useRef, useState, type RefObject } from "react";

import {
  hasClearableFilters,
  hasFilters,
  type FieldChip,
} from "@kikstart/filter-grid";
import { formatPill } from "@kikstart/filter-grid/messages";

import {
  useFilterGridActions,
  useFilterGridMeta,
} from "../provider/filter-grid-context.tsx";
import {
  useCapabilities,
  useEditLock,
  useFilterChips,
  useQueryState,
} from "../provider/filter-grid-hooks.ts";
import { CombineToggle } from "./combine-toggle.tsx";
import { FilterPopoverBody } from "./filter-popover.tsx";
import { useFormat } from "./messages.tsx";
import { AddFilterMenu, ShownFilterRemove } from "./shown-filter-controls.tsx";
import { useShownFilters, type ShownFilter } from "./use-shown-filters.ts";

export interface FilterPillsProps {
  activeOnly?: boolean;
  label?: string;
}

const ADD_FILTER_SHORTCUT = "f";

function usePillText(): (key: string, label: string) => string {
  const { def } = useFilterGridMeta();
  const format = useFormat();
  const chips = useFilterChips();
  const byField = new Map<string, FieldChip[]>();
  for (const { chip } of chips) {
    if (chip.type === "filter") {
      byField.set(chip.field, [...(byField.get(chip.field) ?? []), chip]);
    }
  }
  return (key, label) => {
    const fieldChips = byField.get(key);
    return fieldChips ? formatPill(format, def, fieldChips, label) : label;
  };
}

function findPill(
  bar: RefObject<HTMLDivElement | null>,
  key: string | undefined,
): HTMLElement | null {
  if (key === undefined) {
    return null;
  }
  return (
    bar.current?.querySelector<HTMLElement>(
      `[data-pill="${CSS.escape(key)}"]`,
    ) ?? null
  );
}

interface PillProps {
  shown: ShownFilter;
  onRemove: (shown: ShownFilter) => void;
  reason: string | null;
  popover: PopoverController<string>;
  text: string;
}

function Pill({ shown, popover, text, onRemove, reason }: PillProps) {
  const { filter, active } = shown;
  return (
    <span
      className="fg-pill"
      data-pill-field={filter.field}
      data-active={active ? "" : undefined}
    >
      <PopoverTrigger
        controller={popover}
        payload={filter.field}
        className="fg-pill-trigger"
        data-pill={filter.field}
      >
        <bdi>{text}</bdi>
      </PopoverTrigger>
      <ShownFilterRemove
        shown={shown}
        onRemove={onRemove}
        reason={reason}
        marker={{ "data-pill-remove": filter.field }}
      />
    </span>
  );
}

interface ClearFiltersProps {
  show: boolean;
  reason: string | null;
}

function ClearFilters({ show, reason }: ClearFiltersProps) {
  const format = useFormat();
  const { dispatch } = useFilterGridActions();
  if (!show) {
    return null;
  }
  return (
    <Button
      className="fg-pills-clear"
      aria-description={reason ?? undefined}
      disabled={reason !== null}
      focusableWhenDisabled
      data-pills-clear
      onClick={() => dispatch({ type: "clearFilters" })}
    >
      <bdi>{format("clear-filters")}</bdi>
    </Button>
  );
}

interface PillCombineProps {
  show: boolean;
}

function PillCombine({ show }: PillCombineProps) {
  if (!show) {
    return null;
  }
  return <CombineToggle />;
}

interface PillFilterBodyProps {
  shown: ShownFilter[];
  payload: string | undefined;
}

function PillFilterBody({ shown, payload }: PillFilterBodyProps) {
  const open = shown.find((item) => item.filter.field === payload);
  return <FilterPopoverBody field={open?.field} filter={open?.filter} />;
}

export function FilterPills({ activeOnly = false, label }: FilterPillsProps) {
  const format = useFormat();
  const query = useQueryState();
  const reason = useEditLock();
  const { def } = useFilterGridMeta();
  const capabilities = useCapabilities();
  const shownFilters = useShownFilters();
  const pillText = usePillText();
  const bar = useRef<HTMLDivElement>(null);
  const [popover] = useState(() => createPopoverController<string>());
  const pills = activeOnly
    ? shownFilters.shown.filter((item) => item.active)
    : shownFilters.shown;
  const add = (key: string) => {
    shownFilters.show(key);
    requestAnimationFrame(() => {
      const anchor = findPill(bar, key);
      if (anchor) {
        void popover.open({ payload: key, anchor });
      }
    });
  };
  if (activeOnly && !hasFilters(query)) {
    return null;
  }
  return (
    <div
      ref={bar}
      className="fg-pills"
      role="group"
      aria-label={label ?? format("filters")}
      data-part="filter-pills"
      data-active-only={activeOnly ? "" : undefined}
    >
      {pills.map((shown) => (
        <Pill
          key={shown.filter.field}
          shown={shown}
          popover={popover}
          text={pillText(shown.filter.field, shown.filter.label)}
          onRemove={shownFilters.remove}
          reason={reason}
        />
      ))}
      <AddFilterMenu
        hidden={activeOnly ? [] : shownFilters.hidden}
        reason={reason}
        onAdd={add}
        part="add-filter-trigger"
        menuPart="add-filter-menu"
        shortcut={ADD_FILTER_SHORTCUT}
      />
      <PillCombine
        show={shownFilters.active.length > 1 || query.combine === "or"}
      />
      <ClearFilters
        show={hasClearableFilters(def, query, capabilities)}
        reason={reason}
      />
      <Popover controller={popover}>
        <PopoverContent<string>
          className="fg-popover-filter"
          align="start"
          finalFocus={() => findPill(bar, popover.getPayload())}
          data-part="pill-filter"
        >
          {(state) => (
            <PillFilterBody
              shown={shownFilters.shown}
              payload={state.payload}
            />
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}
