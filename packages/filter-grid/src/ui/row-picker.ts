import { createRovingFocus, definePrimitive } from "@ui-sdk/core";

import { isUnmodified } from "../model/modifier-keys.ts";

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
  onPress?: (id: string, event: KeyboardEvent) => void;
  onCommand?: RowCommandRunner;
}

interface PickerState {
  stop: string | null;
}

export const rowPicker = definePrimitive({
  name: "filter-grid-row-picker",
  options: {
    onPress: "callback",
    onCommand: "callback",
  },
  state: (_options: PickerOptions): PickerState => ({
    stop: null,
  }),
  api: (context) => {
    const roving = createRovingFocus(context, {
      slot: "card",
      key: "stop",
      orientation: () => "both",
    });
    const command = (
      event: KeyboardEvent,
      key: string,
      el: HTMLElement | undefined,
    ): boolean => runCardKey(event, key, el, context.options().onCommand);
    return {
      roving,
      press: (id: string, event: KeyboardEvent) =>
        context.options().onPress?.(id, event),
      command,
    };
  },
  slots: (slot) => ({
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
