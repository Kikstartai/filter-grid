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
import {
  useEffect,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";

import type { GridRow } from "@kikstart/query-grid";

import { isSafeHref } from "./cells.tsx";
import { CheckIcon, MoreIcon } from "./icons.tsx";
import type { GridSelection } from "./data-grid.tsx";
import { countParams, useLocale, useMessages } from "./messages.tsx";
import { withData } from "./part-props.ts";
import { rowPicker, type PickerStatus, type RowCommand } from "./row-picker.ts";

export interface RowFeatureProps {
  rowLabel?: (row: GridRow) => string;
  onRowOpen?: (row: GridRow) => void;
  rowHref?: (row: GridRow) => string | null;
  rowActions?: (row: GridRow) => ReactNode;
  onRowAction?: (value: string, row: GridRow) => unknown;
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

export interface RowSelectionProps {
  onSelectionChange?: (selection: GridSelection) => void;
  selectionKey?: unknown;
  matchingCount?: string | null;
  selectionActions?: ReactNode;
}

interface RowPickerConfig extends RowSelectionProps {
  order: string[];
  resetKey?: unknown;
  onCommand?: (id: string, command: RowCommand) => void;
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
  const [epoch, setEpoch] = useState(0);
  if (seen.resetKey !== resetKey || seen.selectionKey !== selectionKey) {
    setSeen({ resetKey, selectionKey });
    setEpoch(epoch + 1);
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
    if (epoch > 0) {
      handle.api.clear();
    }
  }, [handle, epoch]);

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
            offersMatching={hasNext && status.selectedCount === total}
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
