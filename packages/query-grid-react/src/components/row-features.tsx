"use client";

import { Button } from "@ui-sdk/react/button";
import {
  Menu,
  MenuContent,
  MenuTrigger,
  type MenuController,
} from "@ui-sdk/react/menu";
import type { MouseEvent as ReactMouseEvent, ReactNode } from "react";

import type { GridRow } from "@kikstart/query-grid";

import { isSafeHref } from "./cells.tsx";
import { CheckIcon, MoreIcon } from "./icons.tsx";
import { countParams, useLocale, useMessages } from "./messages.tsx";

export interface RowFeatureProps {
  rowLabel?: (row: GridRow) => string;
  onRowOpen?: (row: GridRow) => void;
  rowHref?: (row: GridRow) => string | null;
  rowActions?: (row: GridRow) => ReactNode;
  onRowAction?: (value: string, row: GridRow) => unknown;
}

export type RowCommand = "open" | "menu";

export function readRowCommand(event: KeyboardEvent): RowCommand | null {
  const plain =
    !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey;
  if (event.key === "Enter" && plain) {
    return "open";
  }
  if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
    return "menu";
  }
  return null;
}

export function isPlainClick(event: ReactMouseEvent): boolean {
  return (
    event.button === 0 &&
    !event.shiftKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey
  );
}

export function opensRows(props: RowFeatureProps): boolean {
  return Boolean(props.onRowOpen ?? props.rowHref);
}

interface RowOpenProps extends Pick<RowFeatureProps, "onRowOpen" | "rowHref"> {
  row: GridRow;
  id: string;
  className?: string;
  children: ReactNode;
}

export function RowOpen({
  row,
  id,
  onRowOpen,
  rowHref,
  className = "qg-row-open",
  children,
}: RowOpenProps) {
  const href = rowHref?.(row);
  if (isSafeHref(href)) {
    return (
      <a
        className={className}
        href={href}
        tabIndex={-1}
        data-row-open={id}
        onClick={(event) => {
          if (onRowOpen && isPlainClick(event)) {
            event.preventDefault();
            onRowOpen(row);
          }
        }}
      >
        {children}
      </a>
    );
  }
  if (!onRowOpen) {
    return children;
  }
  return (
    <Button
      className={className}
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
  const messages = useMessages();
  return (
    <MenuTrigger
      controller={controller}
      payload={row}
      className="qg-row-actions"
      aria-label={messages.rowActions({ label })}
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

interface RowCheckProps {
  id: string;
  checked: boolean;
  tabIndex?: number;
  onPress: (event: MouseEvent | KeyboardEvent) => void;
}

export function RowCheck({
  id,
  checked,
  tabIndex = 0,
  onPress,
}: RowCheckProps) {
  const messages = useMessages();
  return (
    <span
      className="qg-row-check"
      role="checkbox"
      aria-label={messages.selectRow}
      aria-checked={checked}
      data-select-row={id}
      data-checked={checked ? "" : undefined}
      tabIndex={tabIndex}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => onPress(event.nativeEvent)}
      onKeyDown={(event) => {
        if (event.key === " " || event.key === "Enter") {
          event.preventDefault();
          event.stopPropagation();
          onPress(event.nativeEvent);
        }
      }}
    >
      <CheckIcon size={12} />
    </span>
  );
}

export interface SelectionBarProps {
  count: number;
  allMatching: boolean;
  matchingCount?: string | null;
  offersMatching: boolean;
  onSelectMatching: () => void;
  onClear: () => void;
  children?: ReactNode;
}

function SelectionSummary({
  count,
  allMatching,
  matchingCount,
}: Pick<SelectionBarProps, "count" | "allMatching" | "matchingCount">) {
  const messages = useMessages();
  const locale = useLocale();
  if (allMatching) {
    return (
      <bdi data-selection="matching">
        {messages.allMatchingSelected({ rows: matchingCount ?? "" })}
      </bdi>
    );
  }
  return (
    <bdi data-selection="rows" data-value={count}>
      {messages.selectedRows(countParams(count, locale))}
    </bdi>
  );
}

function MatchingOffer({
  allMatching,
  matchingCount,
  offersMatching,
  onSelectMatching,
}: Omit<SelectionBarProps, "count" | "onClear">) {
  const messages = useMessages();
  if (allMatching || !offersMatching || !matchingCount) {
    return null;
  }
  return (
    <Button data-select-matching onClick={onSelectMatching}>
      <bdi>{messages.selectAllMatching({ rows: matchingCount })}</bdi>
    </Button>
  );
}

export function SelectionBarContent(props: SelectionBarProps) {
  const messages = useMessages();
  return (
    <>
      <span role="status">
        <SelectionSummary {...props} />
      </span>
      <MatchingOffer {...props} />
      <Button data-selection-clear onClick={props.onClear}>
        <bdi>{messages.clearSelection}</bdi>
      </Button>
      <span className="qg-selection-actions">{props.children}</span>
    </>
  );
}

export function selectionBarClass(count: number): string {
  return count > 0 ? "qg-selection" : "qg-selection qg-selection-empty";
}
