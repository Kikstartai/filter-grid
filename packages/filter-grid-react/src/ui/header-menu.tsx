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
  PopoverTitle,
  type PopoverController,
} from "@ui-sdk/react/popover";
import { createContext, use } from "react";

import type { BaseFieldDef } from "@kikstart/filter-grid";

import type { GridColumn } from "@kikstart/filter-grid";
import {
  listHeaderSorts,
  pressNextSort,
  type HeaderControls,
} from "./header-sorts.ts";
import { FieldFilter } from "./field-filter.tsx";
import { MoreIcon } from "./icons.tsx";
import { useFormat, type Format } from "./messages.tsx";

export type HeaderMenuAction =
  | "sort-asc"
  | "sort-desc"
  | "sort-add"
  | "sort-remove"
  | "pin"
  | "unpin"
  | "hide"
  | "filter";

export interface HeaderMenuItem {
  action: HeaderMenuAction;
  disabled: boolean;
  reason?: string;
  group: "sort" | "column" | "filter";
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
  if (controls.filters?.[key]) {
    items.push({ action: "filter", disabled: false, group: "filter" });
  }
  return items;
}

function menuItemLabel(format: Format, action: HeaderMenuAction): string {
  const labels: Record<HeaderMenuAction, string> = {
    "sort-asc": format("sort-ascending"),
    "sort-desc": format("sort-descending"),
    "sort-add": format("add-to-sort"),
    "sort-remove": format("remove-from-sort"),
    pin: format("pin"),
    unpin: format("unpin"),
    hide: format("hide-column"),
    filter: format("filter-menu-item"),
  };
  return labels[action];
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
      className="qg-header-menu"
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
      label={menuItemLabel(format, item.action)}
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
        <span className="qg-menu-item-text">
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
    <span className="qg-menu-reason">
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
          className="qg-popover-filter"
          align="start"
          data-part="header-filter"
        >
          {(state) => (
            <HeaderFilterBody
              field={columnOf(state.payload)?.field}
              controls={controls}
            />
          )}
        </PopoverContent>
      </Popover>
    </>
  );
}

interface HeaderFilterBodyProps {
  field: BaseFieldDef | undefined;
  controls: HeaderControls;
}

function HeaderFilterBody({ field, controls }: HeaderFilterBodyProps) {
  const format = useFormat();
  const filter = field ? controls.filters?.[field.key] : undefined;
  if (!field || !filter) {
    return null;
  }
  return (
    <>
      <PopoverTitle>
        {format("filter-field", { label: field.label })}
      </PopoverTitle>
      <FieldFilter field={field} def={filter} />
    </>
  );
}
