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

import type {
  BaseFieldDef,
  SortDirection,
  SortState,
} from "@kikstart/query-grid";

import type { GridColumn } from "./column-state.ts";
import type { HeaderControls } from "./grid-header.tsx";
import { MoreIcon } from "./icons.tsx";
import { useMessages, type QueryGridMessages } from "./messages.tsx";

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

export function listHeaderSorts(controls: HeaderControls): SortState[] {
  if (controls.sorts) {
    return controls.sorts;
  }
  return controls.sort ? [controls.sort] : [];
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
    const held = sortable ? undefined : reason;
    for (const action of ["sort-asc", "sort-desc"] as const) {
      items.push({ action, disabled: !sortable, reason: held, group: "sort" });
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

function menuItemLabel(
  messages: QueryGridMessages,
  action: HeaderMenuAction,
): string {
  const labels: Record<HeaderMenuAction, string> = {
    "sort-asc": messages.sortAscending,
    "sort-desc": messages.sortDescending,
    "sort-add": messages.addToSort,
    "sort-remove": messages.removeFromSort,
    pin: messages.pin,
    unpin: messages.unpin,
    hide: messages.hideColumn,
    filter: messages.filterMenuItem,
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
  const messages = useMessages();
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
      aria-label={messages.columnMenu({ label })}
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
  const messages = useMessages();
  if (!column) {
    return null;
  }
  const items = listHeaderMenuItems(column.field.key, column.pinned, controls);
  return items.map((item, index) => (
    <HeaderMenuEntry
      key={item.action}
      item={item}
      label={menuItemLabel(messages, item.action)}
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
          <HeldReason reason={item.reason} />
        </span>
      </MenuItem>
    </>
  );
}

function HeldReason({ reason }: { reason: string | undefined }) {
  if (!reason) {
    return null;
  }
  return (
    <span className="qg-menu-reason">
      <bdi>{reason}</bdi>
    </span>
  );
}

function firstDirection(controls: HeaderControls): SortDirection {
  return listHeaderSorts(controls)[0]?.direction ?? "asc";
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
  const messages = useMessages();
  const columnOf = (key: string | undefined) =>
    columns.find((column) => column.field.key === key);
  const run = (action: string) => {
    const column = columnOf(menus.menu.getPayload());
    if (!column) {
      return;
    }
    const { key } = column.field;
    if (action === "sort-asc" || action === "sort-desc") {
      controls.onSortChange?.(key, action === "sort-asc" ? "asc" : "desc");
    }
    if (action === "sort-add") {
      controls.onSortAdd?.(key, firstDirection(controls));
    }
    if (action === "sort-remove") {
      controls.onSortRemove?.(key);
    }
    if (action === "pin" || action === "unpin") {
      controls.onPin?.(key, action === "pin");
    }
    if (action === "hide") {
      controls.onHide?.(key);
    }
    if (action === "filter") {
      const anchor = getAnchor(key);
      requestAnimationFrame(() => {
        void menus.filter.open({ payload: key, anchor: anchor ?? undefined });
      });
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
              title={messages.filterField}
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
  title: QueryGridMessages["filterField"];
}

function HeaderFilterBody({ field, controls, title }: HeaderFilterBodyProps) {
  if (!field) {
    return null;
  }
  return (
    <>
      <PopoverTitle>{title({ label: field.label })}</PopoverTitle>
      {controls.filters?.[field.key]}
    </>
  );
}
