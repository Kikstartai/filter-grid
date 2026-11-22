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

export function getTruncatedCell(
  target: EventTarget | null,
): HTMLElement | null {
  if (!(target instanceof Element)) {
    return null;
  }
  const cell = target.closest<HTMLElement>('[role="gridcell"][data-field]');
  if (!cell || cell.hasAttribute("data-wrap")) {
    return null;
  }
  const cut =
    isTruncated(cell) ||
    Array.from(cell.querySelectorAll("*")).some((el) => isTruncated(el));
  return cut ? cell : null;
}

function cellOf(target: EventTarget | null): Element | null {
  return target instanceof Element
    ? target.closest('[role="gridcell"][data-field]')
    : null;
}

export function createCellTooltip(): CellTooltip {
  const controller = createTooltipController<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let shown: Element | null = null;
  const cancel = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const hide = () => {
    cancel();
    shown = null;
    controller.close();
  };
  const show = (target: EventTarget | null, delay: number) => {
    const cell = getTruncatedCell(target);
    if (!cell || cell === shown) {
      return;
    }
    cancel();
    const open = () => {
      shown = cell;
      void controller.open({
        payload: cell.textContent?.trim() ?? "",
        anchor: cell,
      });
    };
    if (delay === 0) {
      open();
      return;
    }
    timer = setTimeout(open, delay);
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
