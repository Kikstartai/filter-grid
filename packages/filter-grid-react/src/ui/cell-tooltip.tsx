"use client";

import {
  createTooltipController,
  Tooltip,
  TooltipContent,
  type TooltipController,
} from "@ui-sdk/react/tooltip";
import type {
  FocusEvent as ReactFocusEvent,
  PointerEvent as ReactPointerEvent,
} from "react";

const HOVER_DELAY_MS = 500;

export interface CellTooltip {
  controller: TooltipController<string>;
  onPointerOver: (event: ReactPointerEvent) => void;
  onPointerOut: (event: ReactPointerEvent) => void;
  onFocus: (event: ReactFocusEvent) => void;
  onBlur: (event: ReactFocusEvent) => void;
  onScroll: () => void;
}

export function isTruncated(el: Element): boolean {
  return el.scrollWidth > el.clientWidth + 1;
}

const CELL = '[role="gridcell"][data-field]';

function cellOf(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element) || target.closest("[data-reorder-handle]")) {
    return null;
  }
  return target.closest<HTMLElement>(CELL);
}

function isCellCut(cell: HTMLElement): boolean {
  return (
    !cell.hasAttribute("data-wrap") &&
    (isTruncated(cell) ||
      Array.from(cell.querySelectorAll("*")).some((el) => isTruncated(el)))
  );
}

export function createCellTooltip(): CellTooltip {
  const controller = createTooltipController<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let target: HTMLElement | null = null;
  let shown: HTMLElement | null = null;
  const hide = () => {
    clearTimeout(timer);
    target = null;
    shown = null;
    controller.close();
  };
  const open = (cell: HTMLElement) => {
    if (cell !== target || !cell.isConnected || !isCellCut(cell)) {
      return;
    }
    shown = cell;
    void controller.open({
      payload: cell.textContent?.trim() ?? "",
      anchor: cell,
    });
  };
  const show = (from: EventTarget | null, delay: number) => {
    const cell = cellOf(from);
    if (!cell || cell === target) {
      return;
    }
    clearTimeout(timer);
    target = cell;
    timer = setTimeout(() => open(cell), delay);
  };
  return {
    controller,
    onPointerOver: (event) => show(event.target, HOVER_DELAY_MS),
    onPointerOut: (event) => {
      if (cellOf(event.relatedTarget) !== cellOf(event.target)) {
        hide();
      }
    },
    onFocus: (event) => {
      if (event.target.matches(":focus-visible")) {
        show(event.target, 0);
      }
    },
    onBlur: hide,
    onScroll: () => {
      if (shown && (!shown.isConnected || shown !== document.activeElement)) {
        hide();
      }
    },
  };
}

interface CellTooltipContentProps {
  controller: TooltipController<string>;
}

export function CellTooltipContent({ controller }: CellTooltipContentProps) {
  return (
    <Tooltip controller={controller}>
      <TooltipContent<string>
        className="qg-cell-tooltip"
        data-part="cell-tooltip"
      >
        {(state) => <bdi>{state.payload}</bdi>}
      </TooltipContent>
    </Tooltip>
  );
}
