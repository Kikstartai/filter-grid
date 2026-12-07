"use client";

import { Button } from "@ui-sdk/react/button";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";

import type { GridFilter } from "@kikstart/filter-grid";

import { PlusIcon, XIcon } from "./icons.tsx";
import { useFormat } from "./messages.tsx";
import type { ShownFilter } from "./use-shown-filters.ts";

interface ShownFilterRemoveProps {
  shown: ShownFilter;
  reason: string | null;
  onRemove: (shown: ShownFilter) => void;
  marker: Record<string, string>;
}

export function ShownFilterRemove({
  shown,
  reason,
  onRemove,
  marker,
}: ShownFilterRemoveProps) {
  const format = useFormat();
  const { filter, active, removable } = shown;
  if (!removable) {
    return null;
  }
  return (
    <Button
      {...marker}
      className="qg-pill-remove"
      aria-label={format(active ? "clear-filter" : "remove-filter", {
        label: filter.label,
      })}
      aria-description={reason ?? undefined}
      disabled={reason !== null}
      focusableWhenDisabled
      onClick={() => onRemove(shown)}
    >
      <XIcon size={12} />
    </Button>
  );
}

interface AddFilterMenuProps {
  parked: GridFilter[];
  reason: string | null;
  onAdd: (key: string) => void;
  part: string;
  menuPart: string;
  shortcut?: string;
}

export function AddFilterMenu({
  parked,
  reason,
  onAdd,
  part,
  menuPart,
  shortcut,
}: AddFilterMenuProps) {
  const format = useFormat();
  if (parked.length === 0) {
    return null;
  }
  return (
    <Menu onAction={onAdd}>
      <MenuTrigger
        className="qg-add-filter"
        shortcut={shortcut}
        disabled={reason !== null}
        focusableWhenDisabled
        aria-description={reason ?? undefined}
        data-part={part}
      >
        <PlusIcon size={14} />
        <bdi>{format("add-filter")}</bdi>
      </MenuTrigger>
      <MenuContent align="start" data-part={menuPart}>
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
