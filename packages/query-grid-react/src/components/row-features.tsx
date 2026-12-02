"use client";

import { Button } from "@ui-sdk/react/button";
import {
  Menu,
  MenuContent,
  MenuTrigger,
  type MenuController,
} from "@ui-sdk/react/menu";
import {
  usePart,
  usePrimitive,
  type PrimitiveHandle,
} from "@ui-sdk/react/primitive";
import { useEffect, useState, type ReactNode } from "react";

import {
  formatValue,
  type BaseFieldDef,
  type GridRow,
} from "@kikstart/query-grid";

import { isSafeHref } from "./cells.tsx";
import { CheckIcon, MoreIcon } from "./icons.tsx";
import type { GridSelection } from "./data-grid.tsx";
import { countParams, useLocale, useMessages } from "./messages.tsx";
import { withData } from "./part-props.ts";
import {
  rowPicker,
  type PickerStatus,
  type RowCommand,
  type RowCommandRunner,
} from "./row-picker.ts";

export interface RowFeatureProps {
  rowLabel?: (row: GridRow) => string;
  onRowOpen?: (row: GridRow) => void;
  rowHref?: (row: GridRow) => string | null;
  rowActions?: (row: GridRow) => ReactNode;
  onRowAction?: (value: string, row: GridRow) => unknown;
}

export function isPlainClick(
  event: Pick<
    MouseEvent,
    "button" | "shiftKey" | "ctrlKey" | "metaKey" | "altKey"
  >,
): boolean {
  return (
    event.button === 0 &&
    !event.shiftKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey
  );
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
  const href = rowHref?.(row);
  if (isSafeHref(href)) {
    return (
      <a
        className="qg-row-open"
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
      className="qg-row-open"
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
  onPress: (event: MouseEvent | KeyboardEvent) => void;
}

export function RowCheck({ id, checked, onPress }: RowCheckProps) {
  const messages = useMessages();
  return (
    <span
      className="qg-row-check"
      role="checkbox"
      aria-label={messages.selectRow}
      aria-checked={checked}
      data-select-row={id}
      data-checked={checked ? "" : undefined}
      tabIndex={0}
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
  canSelectMatching: boolean;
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

function SelectMatchingButton({
  allMatching,
  matchingCount,
  canSelectMatching,
  onSelectMatching,
}: Omit<SelectionBarProps, "count" | "onClear">) {
  const messages = useMessages();
  if (allMatching || !canSelectMatching || !matchingCount) {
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
      <SelectMatchingButton {...props} />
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

export interface RowSelectionProps {
  onSelectionChange?: (selection: GridSelection) => void;
  selectionKey?: unknown;
  matchingCount?: string | null;
  selectionActions?: ReactNode;
}

interface RowPickerConfig extends RowSelectionProps {
  order: string[];
  resetKey?: unknown;
  onCommand?: RowCommandRunner;
}

export interface RowPicker {
  handle: PickerHandle;
  total: number;
  allMatching: boolean;
  selectMatching: () => void;
}

export type PickerHandle = PrimitiveHandle<typeof rowPicker>;

export function useRowPicker(config: RowPickerConfig): RowPicker {
  const { order, resetKey, selectionKey, onSelectionChange } = config;
  const [allMatching, setAllMatching] = useState(false);
  const [seen, setSeen] = useState({ resetKey, selectionKey });
  if (seen.resetKey !== resetKey || seen.selectionKey !== selectionKey) {
    setSeen({ resetKey, selectionKey });
    setAllMatching(false);
  }
  const handle = usePrimitive(rowPicker, {
    order,
    onSelectedChange: (ids: string[]) => {
      const all = allMatching && ids.length > 0 && ids.length === order.length;
      setAllMatching(all);
      onSelectionChange?.({ ids, allMatching: all });
    },
    onCommand: config.onCommand,
  });

  useEffect(() => {
    handle.api.clear();
  }, [handle, resetKey, selectionKey]);

  const loaded = order.length;
  useEffect(() => {
    if (allMatching && loaded > 0) {
      handle.api.selectAll();
    }
  }, [handle, allMatching, loaded]);

  return {
    handle,
    total: order.length,
    allMatching,
    selectMatching: () => {
      setAllMatching(true);
      onSelectionChange?.({ ids: order, allMatching: true });
    },
  };
}

interface PickerSelectionBarProps {
  picker: RowPicker;
  matchingCount?: string | null;
  hasNext: boolean;
  part: string;
  children?: ReactNode;
}

export function PickerSelectionBar({
  picker,
  matchingCount,
  hasNext,
  part,
  children,
}: PickerSelectionBarProps) {
  const { handle, total, allMatching, selectMatching } = picker;
  return usePart(
    handle,
    "status",
    {},
    withData(
      {
        className: (status: PickerStatus) =>
          selectionBarClass(status.selectedCount),
        children: (status: PickerStatus) => (
          <SelectionBarContent
            count={status.selectedCount}
            allMatching={allMatching}
            matchingCount={matchingCount}
            canSelectMatching={hasNext && status.selectedCount === total}
            onSelectMatching={selectMatching}
            onClear={handle.api.clear}
          >
            {children}
          </SelectionBarContent>
        ),
      },
      { "data-part": part },
    ),
    "div",
  );
}

interface PickerCheckBoxProps {
  handle: PickerHandle;
  id: string;
}

export function PickerCheckBox({ handle, id }: PickerCheckBoxProps) {
  const messages = useMessages();
  return usePart(
    handle,
    "check",
    { value: id },
    withData(
      {
        className: "qg-row-check",
        "aria-label": messages.selectRow,
        children: <CheckIcon size={12} />,
      },
      { "data-select-row": id },
    ),
    "span",
  );
}

export interface CardFeatures extends Pick<
  RowFeatureProps,
  "onRowOpen" | "rowHref" | "rowActions"
> {
  picker: PickerHandle;
  menu: MenuController<GridRow>;
  labelOf: (row: GridRow) => string;
}

export function createCardFeatures(
  props: RowFeatureProps,
  title: BaseFieldDef,
  picker: PickerHandle,
  menu: MenuController<GridRow>,
  locale: string,
  currency: string | undefined,
): CardFeatures {
  return {
    picker,
    menu,
    labelOf: (row) =>
      props.rowLabel?.(row) ??
      formatValue(title, row[title.key] ?? null, locale, currency),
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
