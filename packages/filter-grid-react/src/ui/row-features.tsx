"use client";

import { Button } from "@ui-sdk/react/button";
import {
  Menu,
  MenuContent,
  MenuTrigger,
  type MenuController,
} from "@ui-sdk/react/menu";
import { createElement, type ReactNode } from "react";

import {
  formatValue,
  type BaseFieldDef,
  type GridRow,
  type ValueFormat,
  getFieldValue,
} from "@kikstart/filter-grid";

import { useGridLink } from "./grid-link.tsx";
import { isSafeHref } from "./cells.tsx";
import { isPlainClick } from "@kikstart/filter-grid/ui";
import { MoreIcon } from "./icons.tsx";
import { useFormat } from "./messages.tsx";
import type { ReadOrder } from "./row-selection.tsx";
import type { RowCommand } from "@kikstart/filter-grid/ui";

export interface RowFeatureProps {
  rowLabel?: (row: GridRow) => string;
  onRowOpen?: (row: GridRow) => void;
  rowHref?: (row: GridRow) => string | null;
  rowActions?: (row: GridRow) => ReactNode;
  onRowAction?: (value: string, row: GridRow) => unknown;
}

interface RowOpenProps extends Pick<RowFeatureProps, "onRowOpen" | "rowHref"> {
  row: GridRow;
  id: string;
  children: ReactNode;
}

export function RowOpen({
  row,
  id,
  onRowOpen,
  rowHref,
  children,
}: RowOpenProps) {
  const link = useGridLink();
  const href = rowHref?.(row);
  if (isSafeHref(href)) {
    // The React Compiler's lint rejects JSX on a component read from context as one created in render.
    return createElement(link, {
      className: "fg-row-open",
      href,
      tabIndex: -1,
      "data-row-open": id,
      onClick: (event) => {
        if (onRowOpen && isPlainClick(event)) {
          event.preventDefault();
          onRowOpen(row);
        }
      },
      children,
    });
  }
  if (!onRowOpen) {
    return children;
  }
  return (
    <Button
      className="fg-row-open"
      tabIndex={-1}
      data-row-open={id}
      onClick={() => onRowOpen(row)}
    >
      {children}
    </Button>
  );
}

interface RowActionsTriggerProps {
  controller: MenuController<GridRow>;
  row: GridRow;
  id: string;
  label: string;
  tabIndex: number;
}

export function RowActionsTrigger({
  controller,
  row,
  id,
  label,
  tabIndex,
}: RowActionsTriggerProps) {
  const format = useFormat();
  return (
    <MenuTrigger
      controller={controller}
      payload={row}
      className="fg-row-actions"
      aria-label={format("row-actions", { label })}
      data-row-actions={id}
      tabIndex={tabIndex}
    >
      <MoreIcon />
    </MenuTrigger>
  );
}

interface RowActionsMenuProps extends Pick<
  RowFeatureProps,
  "rowActions" | "onRowAction"
> {
  controller: MenuController<GridRow>;
}

export function RowActionsMenu({
  controller,
  rowActions,
  onRowAction,
}: RowActionsMenuProps) {
  if (!rowActions) {
    return null;
  }
  return (
    <Menu
      controller={controller}
      onAction={(value: string) => {
        const row = controller.getPayload();
        return row ? onRowAction?.(value, row) : undefined;
      }}
    >
      <MenuContent<GridRow> align="end" data-part="row-actions-menu">
        {(state) => (state.payload ? rowActions(state.payload) : null)}
      </MenuContent>
    </Menu>
  );
}

export interface CardFeatures extends Pick<
  RowFeatureProps,
  "onRowOpen" | "rowHref" | "rowActions"
> {
  readOrder: ReadOrder;
  menu: MenuController<GridRow>;
  labelOf: (row: GridRow) => string;
}

// A row whose title is blank goes by its key, so it always has a name.
export function createCardFeatures(
  keyField: string,
  props: RowFeatureProps,
  title: BaseFieldDef,
  readOrder: ReadOrder,
  menu: MenuController<GridRow>,
  view: ValueFormat,
): CardFeatures {
  return {
    readOrder,
    menu,
    labelOf: (row) =>
      props.rowLabel?.(row) ??
      (formatValue(title, getFieldValue(title, row), view) ||
        String(row[keyField])),
    onRowOpen: props.onRowOpen,
    rowHref: props.rowHref,
    rowActions: props.rowActions,
  };
}

export function runCardCommand(
  props: Pick<RowFeatureProps, "onRowOpen" | "rowHref" | "rowActions">,
  row: GridRow | undefined,
  command: RowCommand,
  el: HTMLElement,
): boolean {
  if (command === "open" && row && props.onRowOpen) {
    props.onRowOpen(row);
    return true;
  }
  const wanted = command === "open" ? props.rowHref : props.rowActions;
  const target = command === "open" ? "[data-row-open]" : "[data-row-actions]";
  const control = wanted ? el.querySelector<HTMLElement>(target) : null;
  control?.click();
  return Boolean(control);
}

interface CardActionsProps {
  id: string;
  row: GridRow;
  features: CardFeatures;
}

export function CardActions({ id, row, features }: CardActionsProps) {
  if (!features.rowActions) {
    return null;
  }
  return (
    <RowActionsTrigger
      controller={features.menu}
      row={row}
      id={id}
      label={features.labelOf(row)}
      tabIndex={-1}
    />
  );
}
