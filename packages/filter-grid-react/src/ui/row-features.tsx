"use client";

import { Button } from "@ui-sdk/react/button";
import { Checkbox, CheckboxIndicator } from "@ui-sdk/react/checkbox";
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
import { createElement, useEffect, useState, type ReactNode } from "react";

import {
  canSelectMatching,
  formatValue,
  mayOfferMatching,
  readSelectAll,
  type BaseFieldDef,
  type GridRow,
  type LoadedSelection,
  type MatchingRoom,
  type ValueFormat,
  getFieldValue,
} from "@kikstart/filter-grid";

import { useGridLink } from "./grid-link.tsx";
import { isSafeHref } from "./cells.tsx";
import { isPlainClick } from "@kikstart/filter-grid/ui";
import { CheckIcon, MoreIcon } from "./icons.tsx";
import { useFormat } from "./messages.tsx";
import type { GridSelectionBinding } from "./use-grid-feed.ts";
import { withData } from "./part-props.ts";
import { useLatest } from "./use-latest.ts";
import {
  rowPicker,
  type PickerStatus,
  type RowCommand,
  type RowCommandRunner,
} from "@kikstart/filter-grid/ui";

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

interface RowCheckProps {
  id: string;
  checked: boolean;
  onPress: (event: MouseEvent | KeyboardEvent) => void;
}

export function RowCheck({ id, checked, onPress }: RowCheckProps) {
  const format = useFormat();
  return (
    <span
      className="fg-row-check"
      role="checkbox"
      aria-label={format("select-row")}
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

// A new query's rows have not said yet whether more match, so the place stays as the last answer left it.
export function useKeepOffer(room: MatchingRoom): boolean {
  const now = mayOfferMatching(room);
  const [settled, setSettled] = useState(now);
  if (room.pages !== 0 && settled !== now) {
    setSettled(now);
  }
  return room.pages === 0 ? settled : now;
}

interface SelectAllCheckProps extends LoadedSelection {
  onToggle: () => void;
}

export function SelectAllCheck({
  onToggle,
  ...selection
}: SelectAllCheckProps) {
  const format = useFormat();
  return (
    <Checkbox
      aria-label={format("select-all")}
      data-select-all
      checked={readSelectAll(selection)}
      onCheckedChange={onToggle}
    >
      <CheckboxIndicator />
    </Checkbox>
  );
}

export interface SelectionBarProps {
  count: number;
  allMatching: boolean;
  matchingCount?: string | null;
  canSelectMatching: boolean;
  loaded: number;
  keepOffer: boolean;
  onSelectMatching: () => void;
  onClear: () => void;
  children?: ReactNode;
}

function SelectionSummary({
  count,
  allMatching,
  matchingCount,
}: Pick<SelectionBarProps, "count" | "allMatching" | "matchingCount">) {
  const format = useFormat();
  if (allMatching) {
    return (
      <bdi data-selection="matching">
        {format("all-matching-selected", { rows: matchingCount ?? "" })}
      </bdi>
    );
  }
  return (
    <bdi data-selection="rows" data-value={count}>
      {format("selected-rows", { count: count })}
    </bdi>
  );
}

// Holds the offer's size in a narrow bar, where the offer takes a line of its own; the styles hide it and drop it from a wide one.
function OfferPlace({
  keepOffer,
  matchingCount,
}: Pick<SelectionBarProps, "keepOffer" | "matchingCount">) {
  const format = useFormat();
  if (!keepOffer) {
    return null;
  }
  return (
    <Button className="fg-selection-place" aria-hidden disabled tabIndex={-1}>
      <bdi>{format("select-all-matching", { rows: matchingCount ?? "" })}</bdi>
    </Button>
  );
}

function SelectMatchingButton({
  allMatching,
  matchingCount,
  canSelectMatching,
  onSelectMatching,
}: Pick<
  SelectionBarProps,
  "allMatching" | "matchingCount" | "canSelectMatching" | "onSelectMatching"
>) {
  const format = useFormat();
  if (allMatching || !canSelectMatching || !matchingCount) {
    return null;
  }
  return (
    <Button data-select-matching onClick={onSelectMatching}>
      <bdi>{format("select-all-matching", { rows: matchingCount })}</bdi>
    </Button>
  );
}

export function SelectionBarContent(props: SelectionBarProps) {
  const format = useFormat();
  const widest = format("selected-rows", { count: props.loaded });
  return (
    <>
      <span
        className="fg-selection-count"
        role="status"
        data-matching={props.allMatching ? "" : undefined}
        data-widest={widest}
      >
        <SelectionSummary {...props} />
      </span>
      <Button data-selection-clear onClick={props.onClear}>
        <bdi>{format("clear-selection")}</bdi>
      </Button>
      <span className="fg-selection-actions">{props.children}</span>
      <span className="fg-selection-offer" data-widest={widest}>
        <OfferPlace {...props} />
        <SelectMatchingButton {...props} />
      </span>
    </>
  );
}

interface SelectionCellProps {
  part: string;
  children: ReactNode;
}

export function SelectionCell({ part, children }: SelectionCellProps) {
  return (
    <div className="fg-selection-cell" data-part={part}>
      {children}
    </div>
  );
}

export function selectionBarClass(count: number): string {
  return count > 0 ? "fg-selection" : "fg-selection fg-selection-empty";
}

export interface RowSelectionProps extends Partial<GridSelectionBinding> {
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
  const allMatching = config.allMatching ?? false;
  const isAllMatching = useLatest(config.isAllMatching);
  const handle = usePrimitive(rowPicker, {
    order,
    onSelectedChange: (ids: string[]) => onSelectionChange?.(ids, order.length),
    onCommand: config.onCommand,
  });

  useEffect(() => {
    handle.api.clear();
  }, [handle, resetKey, selectionKey]);

  const loaded = order.length;
  useEffect(() => {
    if (allMatching && loaded > 0 && isAllMatching.current?.()) {
      handle.api.selectAll();
    }
  }, [handle, allMatching, loaded, isAllMatching]);

  return {
    handle,
    total: order.length,
    allMatching,
    selectMatching: () => config.onSelectMatching?.(order),
  };
}

interface PickerSelectAllProps {
  picker: RowPicker;
}

export function PickerSelectAll({ picker }: PickerSelectAllProps) {
  const { handle, total, allMatching } = picker;
  return usePart(
    handle,
    "status",
    { id: "select-all" },
    {
      className: "fg-select-all",
      children: (status: PickerStatus) => (
        <SelectAllCheck
          selected={status.selectedCount}
          loaded={total}
          allMatching={allMatching}
          onToggle={handle.api.toggleAll}
        />
      ),
    },
    "span",
  );
}

interface PickerSelectionBarProps {
  picker: RowPicker;
  matchingCount?: string | null;
  hasNext: boolean;
  pages?: number;
  part: string;
  children?: ReactNode;
}

export function PickerSelectionBar({
  picker,
  matchingCount,
  hasNext,
  pages,
  part,
  children,
}: PickerSelectionBarProps) {
  const { handle, total, allMatching, selectMatching } = picker;
  const keepOffer = useKeepOffer({ grouped: false, hasNext, pages });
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
            canSelectMatching={canSelectMatching({
              grouped: false,
              hasNext,
              selected: status.selectedCount,
              loaded: total,
            })}
            loaded={total}
            keepOffer={keepOffer}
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
  const format = useFormat();
  return usePart(
    handle,
    "check",
    { value: id },
    withData(
      {
        className: "fg-row-check",
        "aria-label": format("select-row"),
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
  view: ValueFormat,
): CardFeatures {
  return {
    picker,
    menu,
    labelOf: (row) =>
      props.rowLabel?.(row) ??
      formatValue(title, getFieldValue(title, row), view),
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
