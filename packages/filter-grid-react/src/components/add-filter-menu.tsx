"use client";

import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuItemIndicator,
  MenuTrigger,
} from "@ui-sdk/react/menu";

import { CheckIcon, PlusIcon } from "./icons.tsx";
import { useMessages } from "./messages.tsx";

export interface AddFilterField {
  key: string;
  label: string;
  locked?: boolean;
}

export interface AddFilterMenuProps {
  fields: AddFilterField[];
  shown: string[];
  onShownChange: (shown: string[]) => void;
}

export function resolveShownFilters(
  allowed: string[],
  shown: string[],
  active: string[],
): string[] {
  const kept = shown.filter((key) => allowed.includes(key));
  const forced = active.filter(
    (key) => allowed.includes(key) && !kept.includes(key),
  );
  return [...kept, ...forced];
}

export function toggleShownFilter(
  shown: string[],
  key: string,
  checked: boolean,
): string[] {
  const rest = shown.filter((item) => item !== key);
  return checked ? [...rest, key] : rest;
}

export function AddFilterMenu({
  fields,
  shown,
  onShownChange,
}: AddFilterMenuProps) {
  const messages = useMessages();
  if (fields.length === 0) {
    return null;
  }
  return (
    <Menu
      onCheckedChange={(checked, details) =>
        onShownChange(toggleShownFilter(shown, details.value, checked))
      }
    >
      <MenuTrigger className="qg-add-filter" data-part="add-filter-trigger">
        <PlusIcon size={14} />
        <bdi>{messages.addFilter}</bdi>
      </MenuTrigger>
      <MenuContent align="start" data-part="add-filter-menu">
        {fields.map((field) => (
          <MenuCheckboxItem
            key={field.key}
            value={field.key}
            checked={shown.includes(field.key)}
            disabled={field.locked === true}
            closeOnSelect
            data-add-filter={field.key}
          >
            <MenuItemIndicator keepMounted>
              <CheckIcon size={14} />
            </MenuItemIndicator>
            <bdi>{field.label}</bdi>
          </MenuCheckboxItem>
        ))}
      </MenuContent>
    </Menu>
  );
}
