"use client";

import { Button } from "@ui-sdk/react/button";
import { Checkbox, CheckboxIndicator } from "@ui-sdk/react/checkbox";
import { useState, type ReactNode } from "react";

import {
  canSelectMatching,
  countLoaded,
  mayOfferMatching,
  readSelectAll,
  type MatchingRoom,
  type SelectionState,
} from "@kikstart/filter-grid";

import { useFilterGridState } from "../provider/filter-grid-context.tsx";
import { useMatchingCount } from "../provider/filter-grid-hooks.ts";
import { CheckIcon } from "./icons.tsx";
import { useFormat } from "./messages.tsx";
import { useStoreValue } from "./use-store-value.ts";

function useSelectionState(): SelectionState {
  const { selection } = useFilterGridState();
  return useStoreValue(selection.subscribe, selection.get);
}

// A press reports what the view has loaded, read when it happens, so a new page never draws every check again.
export type ReadOrder = () => string[];

interface RowCheckProps {
  id: string;
  readOrder: ReadOrder;
}

export function RowCheck({ id, readOrder }: RowCheckProps) {
  const format = useFormat();
  const { selection } = useFilterGridState();
  const checked = useStoreValue(selection.subscribe, () =>
    selection.isSelected(id),
  );
  return (
    <span
      className="fg-row-check"
      role="checkbox"
      aria-label={format("select-row")}
      aria-checked={checked}
      data-select-row={id}
      data-checked={checked ? "" : undefined}
      tabIndex={0}
      onClick={(event) => selection.press(id, readOrder(), event.shiftKey)}
      onKeyDown={(event) => {
        if (event.key === " " || event.key === "Enter") {
          event.preventDefault();
          event.stopPropagation();
          selection.press(id, readOrder(), event.shiftKey);
        }
      }}
    >
      <CheckIcon size={12} />
    </span>
  );
}

interface SelectAllProps {
  order: string[];
}

export function SelectAll({ order }: SelectAllProps) {
  const format = useFormat();
  const { selection } = useFilterGridState();
  const selected = countLoaded(useSelectionState(), order);
  return (
    <span className="fg-select-all">
      <Checkbox
        aria-label={format("select-all")}
        data-select-all
        checked={readSelectAll({ selected, loaded: order.length })}
        onCheckedChange={() => selection.toggleAll(order)}
      >
        <CheckboxIndicator />
      </Checkbox>
    </span>
  );
}

// A new query's rows have not said yet whether more match, so the place stays as the last answer left it.
function useKeepOffer(room: MatchingRoom): boolean {
  const now = mayOfferMatching(room);
  const [settled, setSettled] = useState(now);
  if (room.pages !== 0 && settled !== now) {
    setSettled(now);
  }
  return room.pages === 0 ? settled : now;
}

interface SelectionBarContentProps {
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
}: Pick<SelectionBarContentProps, "count" | "allMatching" | "matchingCount">) {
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
}: Pick<SelectionBarContentProps, "keepOffer" | "matchingCount">) {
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
  SelectionBarContentProps,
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

function SelectionBarContent(props: SelectionBarContentProps) {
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

export interface RowSelectionProps {
  selectionActions?: ReactNode;
}

interface SelectionBarProps extends MatchingRoom {
  order: string[];
  part: string;
  children?: ReactNode;
}

export function SelectionBar({
  order,
  part,
  children,
  ...room
}: SelectionBarProps) {
  const { selection } = useFilterGridState();
  const state = useSelectionState();
  const matchingCount = useMatchingCount();
  const keepOffer = useKeepOffer(room);
  const loaded = order.length;
  const count = state.allMatching ? loaded : state.ids.length;
  const some = state.allMatching || count > 0;
  return (
    <div
      className={some ? "fg-selection" : "fg-selection fg-selection-empty"}
      data-part={part}
    >
      <SelectionBarContent
        count={count}
        allMatching={state.allMatching}
        matchingCount={matchingCount}
        canSelectMatching={canSelectMatching({
          ...room,
          selected: countLoaded(state, order),
          loaded,
        })}
        loaded={loaded}
        keepOffer={keepOffer}
        onSelectMatching={selection.selectMatching}
        onClear={selection.clear}
      >
        {children}
      </SelectionBarContent>
    </div>
  );
}

interface SelectedStatusProps {
  loaded: number;
}

export function SelectedStatus({ loaded }: SelectedStatusProps) {
  const { ids, allMatching } = useSelectionState();
  return (
    <span
      data-status="selected"
      data-value={allMatching ? loaded : ids.length}
      hidden
    />
  );
}
