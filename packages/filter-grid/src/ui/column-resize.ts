import { bindDrag, dragThreshold, isRTL } from "@ui-sdk/core";

import {
  beginResize,
  cancelResize,
  resizeWidth,
  stepWidth,
  type ResizeSession,
} from "../model/column-state.ts";

export type ColumnResize = (key: string, width: number) => void;

export interface ResizedColumn {
  key: string;
  width: number;
}

export interface ColumnResizer {
  pointerdown: (
    el: HTMLElement,
    event: PointerEvent,
    column: ResizedColumn,
  ) => void;
  keydown: (
    el: HTMLElement,
    event: KeyboardEvent,
    column: ResizedColumn,
  ) => boolean;
  blur: () => void;
  stop: () => void;
}

// A column edge resizes by drag or arrow keys, mirrored in a right-to-left page, and Escape puts back the width the drag or the keys started from.
export function createColumnResizer(resize: ColumnResize): ColumnResizer {
  let stopDrag: (() => void) | null = null;
  let keys: ResizeSession | null = null;
  const stop = () => {
    stopDrag?.();
    stopDrag = null;
  };
  return {
    pointerdown: (el, event, { key, width }) => {
      if (event.button !== 0) {
        return;
      }
      const session = beginResize(key, width);
      const originX = event.clientX;
      const rtl = isRTL(el);
      stop();
      stopDrag = bindDrag(el, event, {
        threshold: dragThreshold,
        cancelOnEscape: true,
        onMove: ({ x }) => resize(key, resizeWidth(session, x - originX, rtl)),
        onEnd: (_event, canceled) => {
          if (canceled) {
            resize(key, cancelResize(session));
          }
        },
      });
    },
    keydown: (el, event, { key, width }) => {
      if (event.key === "Escape" && keys) {
        resize(key, cancelResize(keys));
        keys = null;
        return true;
      }
      const next = stepWidth(width, event.key, event.shiftKey, isRTL(el));
      if (next === width) {
        return false;
      }
      event.preventDefault();
      keys ??= beginResize(key, width);
      resize(key, next);
      return true;
    },
    blur: () => {
      keys = null;
    },
    stop,
  };
}
