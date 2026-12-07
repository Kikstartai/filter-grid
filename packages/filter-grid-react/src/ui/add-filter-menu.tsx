"use client";

import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuItemIndicator,
  MenuTrigger,
} from "@ui-sdk/react/menu";

import { toggleShownFilter } from "@kikstart/filter-grid";

import { CheckIcon, PlusIcon } from "./icons.tsx";
import { useFormat } from "./messages.tsx";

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

export function AddFilterMenu({
  fields,
  shown,
  onShownChange,
}: AddFilterMenuProps) {
  const format = useFormat();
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
        <bdi>{format("add-filter")}</bdi>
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
