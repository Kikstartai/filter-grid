import {
  createChange,
  createRovingFocus,
  createSelection,
  definePrimitive,
} from "@ui-sdk/core";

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

interface PickerOptions {
  order: string[];
  onSelectedChange?: (selected: string[]) => void;
  onCommand?: (id: string, command: RowCommand) => void;
}

interface PickerState {
  selected: string[];
  stop: string | null;
}

export interface PickerStatus {
  selectedCount: number;
}

export interface PickerCheck {
  checked: boolean;
}

const IMPERATIVE = { reason: "imperative" } as const;

/** @internal */
export const rowPicker = definePrimitive({
  name: "query-grid-row-picker",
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
    // A control inside the card keeps its own keys; only the card itself opens or shows its menu.
    const command = (
      event: KeyboardEvent,
      id: string,
      el: HTMLElement | undefined,
    ): boolean => {
      const onCard = el !== undefined && event.target === el;
      const found = onCard ? readRowCommand(event) : null;
      const run = context.options().onCommand;
      if (!found || !run) {
        return false;
      }
      event.preventDefault();
      run(id, found);
      return true;
    };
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
      state: (state, { key }) => ({ checked: state.selected.includes(key) }),
      attrs: (state, { key }) => {
        const checked = state.selected.includes(key);
        return {
          role: "checkbox",
          tabindex: "0",
          "aria-checked": String(checked),
          "data-checked": checked ? "" : undefined,
        };
      },
      on: {
        pointerdown: (event) => event.stopPropagation(),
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
