import {
  createReorder,
  createRovingFocus,
  definePrimitive,
  type ReorderDraft,
} from "@ui-sdk/core";

export interface HeaderOptions {
  order: string[];
  onOrderChange?: (order: string[]) => void;
}

export interface HeaderState {
  value: string[];
  moving: ReorderDraft | null;
  stop: string | null;
}

// The table's header row: one tab stop moved by the arrow keys, and columns dragged or moved by keyboard into a new order.
export const headerRow = definePrimitive({
  name: "filter-grid-header",
  options: { order: "list", onOrderChange: "callback" },
  state: (options: HeaderOptions): HeaderState => ({
    value: options.order,
    moving: null,
    stop: null,
  }),
  api: (context) => {
    const roving = createRovingFocus(context, {
      slot: "column",
      key: "stop",
      orientation: () => "horizontal",
    });
    const reorder = createReorder(context, {
      slot: "column",
      key: "value",
      draft: "moving",
      set: (value) => {
        context.store.set({ value });
        context.options().onOrderChange?.(value);
        return true;
      },
      orientation: () => "horizontal",
    });
    context.onOptions((options) => {
      const { value, moving } = context.store.get();
      const same =
        options.order.length === value.length &&
        options.order.every((key, index) => key === value[index]);
      if (!moving && !same) {
        context.store.set({ value: options.order });
      }
    });
    return { roving, reorder };
  },
  slots: (slot) => ({
    root: slot<object, { order: string[] }>({
      state: (state, { api }) => ({ order: api.reorder.order(state) }),
    }),
    column: slot<{ value: string }>({
      props: { value: "string" },
      role: "columnheader",
      attrs: (state, { key, props, api }) => ({
        tabindex: api.roving.tabIndex(state, { key, props }),
        "data-dragging": api.reorder.dragging(state, key) ? "" : undefined,
        "data-moving": api.reorder.moving(state, key) ? "" : undefined,
      }),
      on: {
        keydown: (event, { el, api, key }) => {
          if (!el || event.target !== el) {
            return;
          }
          if (!api.reorder.keydown(event, key)) {
            api.roving.keydown(event, el);
          }
        },
        pointerdown: (event, { api, key }) => {
          const onControl =
            event.target instanceof Element &&
            event.target.closest("[data-no-drag]") !== null;
          if (!onControl) {
            api.reorder.pointerdown(event, key);
          }
        },
      },
      bind: (el, part) => {
        const reveal = () => {
          const moving = part.store.get().moving;
          if (moving && !moving.pointer && moving.key === part.key) {
            requestAnimationFrame(() =>
              el.scrollIntoView({ block: "nearest", inline: "center" }),
            );
          }
        };
        const cleanups = [
          part.api.roving.bind(el, part),
          part.api.reorder.bind(el, part),
          part.store.subscribe(reveal),
        ];
        return () => cleanups.forEach((cleanup) => cleanup());
      },
    }),
  }),
});
