"use client";

import {
  createMenuController,
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
  type MenuController,
} from "@ui-sdk/react/menu";
import {
  createPopoverController,
  Popover,
  PopoverContent,
  PopoverTrigger,
  type PopoverController,
} from "@ui-sdk/react/popover";
import { createContext, use } from "react";

import type { BaseFieldDef, GridColumn } from "@kikstart/filter-grid";
import {
  formatSortDirection,
  type Format,
  type MessageKey,
} from "@kikstart/filter-grid/messages";

import {
  listHeaderSorts,
  pressNextSort,
  type HeaderControls,
} from "./header-sorts.ts";
import { FilterPopoverBody } from "./filter-popover.tsx";
import { FilterIcon, MoreIcon } from "./icons.tsx";
import { useFormat } from "./messages.tsx";

export type HeaderMenuAction =
  | "sort-asc"
  | "sort-desc"
  | "sort-add"
  | "sort-remove"
  | "filter"
  | "filter-clear"
  | "group"
  | "pin"
  | "unpin"
  | "hide";

export interface HeaderMenuItem {
  action: HeaderMenuAction;
  disabled: boolean;
  reason?: string;
  group: "sort" | "filter" | "group" | "column";
}

export function listHeaderMenuItems(
  key: string,
  pinned: boolean,
  controls: HeaderControls,
): HeaderMenuItem[] {
  const items: HeaderMenuItem[] = [];
  const sorts = listHeaderSorts(controls);
  const position = sorts.findIndex((sort) => sort.field === key);
  const sortable = controls.sortableFields?.includes(key) === true;
  const reason = controls.sortReasons?.[key];
  if (controls.onSortChange && (sortable || reason !== undefined)) {
    for (const action of ["sort-asc", "sort-desc"] as const) {
      items.push({
        action,
        disabled: !sortable,
        reason: sortable ? undefined : reason,
        group: "sort",
      });
    }
  }
  const addable =
    controls.onSortAdd !== undefined &&
    position < 0 &&
    sorts.length > 0 &&
    controls.addableSortFields?.includes(key) === true;
  if (addable) {
    items.push({ action: "sort-add", disabled: false, group: "sort" });
  }
  if (controls.onSortRemove && position > 0) {
    items.push({ action: "sort-remove", disabled: false, group: "sort" });
  }
  if (controls.filters?.[key]) {
    items.push({ action: "filter", disabled: false, group: "filter" });
  }
  if (controls.onFilterClear && controls.activeFilters?.includes(key)) {
    items.push({
      action: "filter-clear",
      disabled: controls.filterClearReason !== undefined,
      reason: controls.filterClearReason,
      group: "filter",
    });
  }
  if (controls.onGroup && controls.groupFields?.includes(key)) {
    items.push({ action: "group", disabled: false, group: "group" });
  }
  if (controls.onPin) {
    items.push({
      action: pinned ? "unpin" : "pin",
      disabled: false,
      group: "column",
    });
  }
  if (controls.onHide) {
    items.push({ action: "hide", disabled: false, group: "column" });
  }
  return items;
}

const MENU_MESSAGES: Record<
  Exclude<HeaderMenuAction, "sort-asc" | "sort-desc" | "group">,
  MessageKey
> = {
  "sort-add": "add-to-sort",
  "sort-remove": "remove-from-sort",
  filter: "filter-menu-item",
  "filter-clear": "clear-filter-item",
  pin: "pin",
  unpin: "unpin",
  hide: "hide-column",
};

export function menuItemLabel(
  format: Format,
  field: BaseFieldDef,
  action: HeaderMenuAction,
): string {
  if (action === "sort-asc") {
    return formatSortDirection(format, field, "asc");
  }
  if (action === "sort-desc") {
    return formatSortDirection(format, field, "desc");
  }
  if (action === "group") {
    return format("group-by-column", { column: field.label });
  }
  return format(MENU_MESSAGES[action]);
}

interface HeaderMenus {
  menu: MenuController<string>;
  filter: PopoverController<string>;
}

export function createHeaderMenus(): HeaderMenus {
  return {
    menu: createMenuController<string>(),
    filter: createPopoverController<string>(),
  };
}

export const HeaderMenusContext = createContext<HeaderMenus | null>(null);

interface HeaderMenuButtonProps {
  column: GridColumn;
  controls: HeaderControls;
}

export function HeaderFilterButton({
  column,
  controls,
}: HeaderMenuButtonProps) {
  const format = useFormat();
  const menus = use(HeaderMenusContext);
  const { key, label } = column.field;
  const filtered =
    controls.activeFilters?.includes(key) === true &&
    controls.filters?.[key] !== undefined;
  if (!menus || !filtered) {
    return null;
  }
  return (
    <PopoverTrigger
      controller={menus.filter}
      payload={key}
      className="fg-header-filter"
      data-no-drag
      data-header-filter={key}
      aria-label={format("column-filtered", { label })}
    >
      <FilterIcon size={12} />
    </PopoverTrigger>
  );
}

export function HeaderMenuButton({ column, controls }: HeaderMenuButtonProps) {
  const format = useFormat();
  const menus = use(HeaderMenusContext);
  const { key, label } = column.field;
  if (
    !menus ||
    listHeaderMenuItems(key, column.pinned, controls).length === 0
  ) {
    return null;
  }
  const active = controls.activeFilters?.includes(key) === true;
  return (
    <MenuTrigger
      controller={menus.menu}
      payload={key}
      className="fg-header-menu"
      data-no-drag
      data-header-menu={key}
      data-active={active ? "" : undefined}
      aria-label={format("column-menu", { label })}
    >
      <MoreIcon size={14} />
    </MenuTrigger>
  );
}

interface HeaderMenuItemsProps {
  column: GridColumn | undefined;
  controls: HeaderControls;
}

function HeaderMenuItems({ column, controls }: HeaderMenuItemsProps) {
  const format = useFormat();
  if (!column) {
    return null;
  }
  const items = listHeaderMenuItems(column.field.key, column.pinned, controls);
  return items.map((item, index) => (
    <HeaderMenuEntry
      key={item.action}
      item={item}
      label={menuItemLabel(format, column.field, item.action)}
      separated={index > 0 && items[index - 1]?.group !== item.group}
    />
  ));
}

interface HeaderMenuEntryProps {
  item: HeaderMenuItem;
  label: string;
  separated: boolean;
}

function HeaderMenuEntry({ item, label, separated }: HeaderMenuEntryProps) {
  return (
    <>
      {separated ? <MenuSeparator /> : null}
      <MenuItem
        value={item.action}
        label={label}
        disabled={item.disabled}
        title={item.reason}
        data-header-menu-item={item.action}
      >
        <span className="fg-menu-item-text">
          <bdi>{label}</bdi>
          <MenuItemReason reason={item.reason} />
        </span>
      </MenuItem>
    </>
  );
}

function MenuItemReason({ reason }: { reason: string | undefined }) {
  if (!reason) {
    return null;
  }
  return (
    <span className="fg-menu-reason">
      <bdi>{reason}</bdi>
    </span>
  );
}

interface HeaderMenuProps {
  menus: HeaderMenus;
  columns: GridColumn[];
  controls: HeaderControls;
  getAnchor: (key: string) => Element | null;
}

export function HeaderMenu({
  menus,
  columns,
  controls,
  getAnchor,
}: HeaderMenuProps) {
  const columnOf = (key: string | undefined) =>
    columns.find((column) => column.field.key === key);
  const runAction = (action: HeaderMenuAction, key: string) => {
    switch (action) {
      case "sort-asc": {
        controls.onSortChange?.(key, "asc");
        return;
      }
      case "sort-desc": {
        controls.onSortChange?.(key, "desc");
        return;
      }
      case "sort-add": {
        pressNextSort(controls, listHeaderSorts(controls), key);
        return;
      }
      case "sort-remove": {
        controls.onSortRemove?.(key);
        return;
      }
      case "pin":
      case "unpin": {
        controls.onPin?.(key, action === "pin");
        return;
      }
      case "hide": {
        controls.onHide?.(key);
        return;
      }
      case "filter": {
        const anchor = getAnchor(key) ?? undefined;
        requestAnimationFrame(() => {
          void menus.filter.open({ payload: key, anchor });
        });
        return;
      }
      case "filter-clear": {
        controls.onFilterClear?.(key);
        return;
      }
      case "group": {
        controls.onGroup?.(key);
        return;
      }
    }
  };
  const run = (value: string) => {
    const key = columnOf(menus.menu.getPayload())?.field.key;
    if (key) {
      runAction(value as HeaderMenuAction, key);
    }
  };
  return (
    <>
      <Menu controller={menus.menu} onAction={run}>
        <MenuContent<string> align="start" data-part="header-menu">
          {(state) => (
            <HeaderMenuItems
              column={columnOf(state.payload)}
              controls={controls}
            />
          )}
        </MenuContent>
      </Menu>
      <Popover controller={menus.filter}>
        <PopoverContent<string>
          className="fg-popover-filter"
          align="start"
          data-part="header-filter"
        >
          {(state) => (
            <FilterPopoverBody
              field={columnOf(state.payload)?.field}
              filter={
                state.payload === undefined
                  ? undefined
                  : controls.filters?.[state.payload]
              }
            />
          )}
        </PopoverContent>
      </Popover>
    </>
  );
}
