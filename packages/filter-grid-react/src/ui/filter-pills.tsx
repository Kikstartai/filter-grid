"use client";

import { Button } from "@ui-sdk/react/button";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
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
  type FieldChip,
  type GridFilter,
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
import { PlusIcon, XIcon } from "./icons.tsx";
import { useFormat } from "./messages.tsx";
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
  return (key, label) => {
    const fieldChips = chips
      .map(({ chip }) => chip)
      .filter(
        (chip): chip is FieldChip =>
          chip.type === "filter" && chip.field === key,
      );
    return fieldChips.length > 0
      ? formatPill(format, def, fieldChips, label)
      : label;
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

interface PillRemoveProps {
  shown: ShownFilter;
  onRemove: (shown: ShownFilter) => void;
  reason: string | null;
}

function PillRemove({ shown, onRemove, reason }: PillRemoveProps) {
  const format = useFormat();
  const { filter, active } = shown;
  const removable = !filter.required && (active || filter.parked);
  if (!removable) {
    return null;
  }
  return (
    <Button
      className="qg-pill-remove"
      aria-label={format(active ? "clear-filter" : "remove-filter", {
        label: filter.label,
      })}
      aria-description={reason ?? undefined}
      disabled={reason !== null}
      focusableWhenDisabled
      data-pill-remove={filter.field}
      onClick={() => onRemove(shown)}
    >
      <XIcon size={12} />
    </Button>
  );
}

interface PillProps extends PillRemoveProps {
  popover: PopoverController<string>;
  text: string;
}

function Pill({ shown, popover, text, onRemove, reason }: PillProps) {
  const { filter, active } = shown;
  return (
    <span
      className="qg-pill"
      data-pill-field={filter.field}
      data-active={active ? "" : undefined}
    >
      <PopoverTrigger
        controller={popover}
        payload={filter.field}
        className="qg-pill-trigger"
        data-pill={filter.field}
      >
        <bdi>{text}</bdi>
      </PopoverTrigger>
      <PillRemove shown={shown} onRemove={onRemove} reason={reason} />
    </span>
  );
}

interface AddFilterProps {
  parked: GridFilter[];
  reason: string | null;
  onAdd: (key: string) => void;
}

function AddFilter({ parked, reason, onAdd }: AddFilterProps) {
  const format = useFormat();
  if (parked.length === 0) {
    return null;
  }
  return (
    <Menu onAction={onAdd}>
      <MenuTrigger
        className="qg-add-filter"
        shortcut={ADD_FILTER_SHORTCUT}
        disabled={reason !== null}
        focusableWhenDisabled
        aria-description={reason ?? undefined}
        data-part="add-filter-trigger"
      >
        <PlusIcon size={14} />
        <bdi>{format("add-filter")}</bdi>
      </MenuTrigger>
      <MenuContent align="start" data-part="add-filter-menu">
        {parked.map((filter) => (
          <MenuItem
            key={filter.field}
            value={filter.field}
            label={filter.label}
            data-add-filter={filter.field}
          >
            <bdi>{filter.label}</bdi>
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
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
      className="qg-pills-clear"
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
  const { dispatch } = useFilterGridActions();
  const { def } = useFilterGridMeta();
  const capabilities = useCapabilities();
  const shownFilters = useShownFilters();
  const pillText = usePillText();
  const bar = useRef<HTMLDivElement>(null);
  const [popover] = useState(() => createPopoverController<string>());
  const pills = activeOnly
    ? shownFilters.shown.filter((item) => item.active)
    : shownFilters.shown;
  const filtered = query.filters.length > 0 || query.combine === "or";
  const remove = ({ filter, active }: ShownFilter) => {
    if (filter.parked) {
      shownFilters.hide(filter.field);
      return;
    }
    if (active) {
      dispatch({ type: "removeFilter", field: filter.field });
    }
  };
  const add = (key: string) => {
    shownFilters.show(key);
    requestAnimationFrame(() => {
      const anchor = findPill(bar, key);
      if (anchor) {
        void popover.open({ payload: key, anchor });
      }
    });
  };
  if (activeOnly && !filtered) {
    return null;
  }
  return (
    <div
      ref={bar}
      className="qg-pills"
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
          onRemove={remove}
          reason={reason}
        />
      ))}
      <AddFilter
        parked={activeOnly ? [] : shownFilters.parked}
        reason={reason}
        onAdd={add}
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
          className="qg-popover-filter"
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
