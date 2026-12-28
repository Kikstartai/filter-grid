import {
  createChange,
  createRovingFocus,
  createSelection,
  definePrimitive,
} from "@ui-sdk/core";

import { isUnmodified } from "../model/modifier-keys.ts";
import { readSelectedSet } from "./grid-primitive.ts";

export type RowCommand = "open" | "menu";

export type RowCommandRunner = (
  id: string,
  command: RowCommand,
  el: HTMLElement,
) => boolean;

export function readRowCommand(event: KeyboardEvent): RowCommand | null {
  if (event.key === "Enter" && isUnmodified(event)) {
    return "open";
  }
  if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
    return "menu";
  }
  return null;
}

// A control inside the card keeps its own keys; only the card itself opens or shows its menu.
export function runCardKey(
  event: KeyboardEvent,
  id: string,
  el: HTMLElement | undefined,
  run: RowCommandRunner | undefined,
): boolean {
  const found = el && event.target === el ? readRowCommand(event) : null;
  if (!found || !el || !run?.(id, found, el)) {
    return false;
  }
  event.preventDefault();
  return true;
}

interface PickerOptions {
  order: string[];
  onSelectedChange?: (selected: string[]) => void;
  onCommand?: RowCommandRunner;
}

interface PickerState {
  selected: string[];
  stop: string | null;
}

export interface PickerStatus {
  selectedCount: number;
}

interface PickerCheck {
  checked: boolean;
}

const IMPERATIVE = { reason: "imperative" } as const;

export const rowPicker = definePrimitive({
  name: "filter-grid-row-picker",
  options: {
    order: "value",
    onSelectedChange: "callback",
    onCommand: "callback",
  },
  state: (_options: PickerOptions): PickerState => ({
    selected: [],
    stop: null,
  }),
  api: (context) => {
    const change = createChange(context);
    const roving = createRovingFocus(context, {
      slot: "card",
      key: "stop",
      orientation: () => "both",
    });
    const selection = createSelection(context, {
      key: "selected",
      set: (value, details) => change("selected", value, details),
      order: () => context.options().order,
      multiple: () => true,
    });
    const press = (id: string, event: MouseEvent | KeyboardEvent) => {
      const why = { reason: "item-press", event } as const;
      if (event.shiftKey) {
        selection.extend(id, why);
        return;
      }
      selection.toggle(id, why);
    };
    const command = (
      event: KeyboardEvent,
      key: string,
      el: HTMLElement | undefined,
    ): boolean => runCardKey(event, key, el, context.options().onCommand);
    return {
      roving,
      selection,
      press,
      command,
      clear: () => {
        if (context.store.get().selected.length > 0) {
          change("selected", [], IMPERATIVE);
        }
      },
      toggleAll: () => selection.toggleAll(IMPERATIVE),
      selectAll: () =>
        change("selected", [...context.options().order], IMPERATIVE),
    };
  },
  slots: (slot) => ({
    status: slot<object, PickerStatus>({
      state: (state) => ({ selectedCount: state.selected.length }),
    }),
    check: slot<{ value: string }, PickerCheck>({
      props: { value: "string" },
      state: (state, { key }) => ({
        checked: readSelectedSet(state.selected).has(key),
      }),
      attrs: (state, { key }) => {
        const checked = readSelectedSet(state.selected).has(key);
        return {
          role: "checkbox",
          tabindex: "0",
          "aria-checked": String(checked),
          "data-checked": checked ? "" : undefined,
        };
      },
      on: {
        click: (event, { api, key }) => api.press(key, event),
        keydown: (event, { api, key }) => {
          if (event.key === " " || event.key === "Enter") {
            event.preventDefault();
            event.stopPropagation();
            api.press(key, event);
          }
        },
      },
    }),
    card: slot<{ value: string }>({
      props: { value: "string" },
      attrs: (state, { key, props, api }) => ({
        tabindex: api.roving.tabIndex(state, { key, props }),
      }),
      on: {
        keydown: (event, { el, api, key }) => {
          if (event.key === " " && event.target === el) {
            event.preventDefault();
            api.press(key, event);
            return;
          }
          if (!api.command(event, key, el) && el) {
            api.roving.keydown(event, el);
          }
        },
      },
      bind: (el, part) => part.api.roving.bind(el, part),
    }),
  }),
});
