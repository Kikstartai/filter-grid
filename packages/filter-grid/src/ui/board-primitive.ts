import {
  createRovingFocus,
  createTransfer,
  createVirtualizer,
  definePrimitive,
  type TransferDraft,
  type TransferLists,
  type Virtualizer,
  type VirtualItem,
} from "@ui-sdk/core";

import { runCardKey, type RowCommandRunner } from "./row-picker.ts";

export const CARD_GAP = 8;
const CARD_ESTIMATE = 98;
const CARD_CONTROL = "a[href], button, [role=checkbox]";
const CARD_HANDLE = "[data-row-open]";

export interface BoardMove {
  id: string;
  from: string;
  to: string;
  index: number;
  after: string | null;
  before: string | null;
}

export interface BoardSource {
  statusOf: (id: string) => string | null;
  idsOf: (list: string) => string[];
  allows: (from: string, to: string) => boolean;
  loadMore: (list: string) => void;
}

// The other cards are read as if the moving card were lifted out, so the answer does not depend on where it sits now.
export function resolveDropIndex(
  items: readonly Pick<VirtualItem, "index" | "start" | "size">[],
  offset: number,
  count: number,
  moving: number | null,
  lead: number,
  size: number,
): number {
  if (count === 0) {
    return 0;
  }
  const lifted = items.find((item) => item.index === moving)?.size ?? size;
  const clamp = (index: number) => Math.max(0, Math.min(count - 1, index));
  let after = -1;
  for (const item of items) {
    if (item.index === moving) {
      continue;
    }
    const below = moving !== null && item.index > moving;
    const position = below ? item.index - 1 : item.index;
    const start = below ? item.start - lifted : item.start;
    if (start + (item.size + size + lead) / 2 >= offset) {
      return clamp(position);
    }
    after = position + 1;
  }
  return clamp(after < 0 ? count - 1 : after);
}

interface BoardOptions {
  source: BoardSource;
  reorderable?: boolean;
  onMove?: (move: BoardMove) => void;
  onCommand?: RowCommandRunner;
}

interface KeptIndexes {
  ids: string[];
  moving: string | null;
  stop: string | null;
  indexes: number[];
}

interface DragWatch {
  key: string;
  middle: number;
  size: number;
  started: boolean;
  dispose: () => void;
}

interface BoardState {
  lists: TransferLists;
  moving: TransferDraft | null;
  stop: string | null;
}

export const board = definePrimitive({
  name: "filter-grid-board",
  options: {
    source: "value",
    reorderable: "value",
    onMove: "callback",
    onCommand: "callback",
  },
  state: (_options: BoardOptions): BoardState => ({
    lists: {},
    moving: null,
    stop: null,
  }),
  api: (context) => {
    const roving = createRovingFocus(context, { slot: "card", key: "stop" });
    const accepts = (key: string, list: string) => {
      const { source } = context.options();
      const from = source.statusOf(key);
      return from !== null && (from === list || source.allows(from, list));
    };
    const closed = (state: BoardState, list: string) =>
      state.moving !== null && !accepts(state.moving.key, list);
    const transfer = createTransfer(context, {
      key: "lists",
      draft: "moving",
      set: (value, details) => {
        const { key, from, to, index } = details;
        const lists = context.store.get().lists;
        const within = from === to;
        if (
          within &&
          (!context.options().reorderable ||
            (lists[from] ?? []).indexOf(key) === index)
        ) {
          return false;
        }
        context.store.set({ lists: value });
        const placed = value[to] ?? [];
        context.options().onMove?.({
          id: key,
          from,
          to,
          index,
          after: placed[index - 1] ?? null,
          before: placed[index + 1] ?? null,
        });
        return true;
      },
      accepts,
    });
    // A lane whose list is not set yet draws its loaded rows, so its cards are in the first render.
    const listIds = (state: BoardState, list: string) =>
      transfer.lists(state)[list] ?? context.options().source.idsOf(list);
    const idsOf = (list: string) => listIds(context.store.get(), list);
    const virtuals = new Map<string, Virtualizer>();
    const virtualFor = (list: string): Virtualizer => {
      const existing = virtuals.get(list);
      if (existing) {
        return existing;
      }
      let kept: KeptIndexes = {
        ids: [],
        moving: null,
        stop: null,
        indexes: [],
      };
      const virtual = createVirtualizer({
        count: () => idsOf(list).length,
        estimate: () => CARD_ESTIMATE,
        key: (index) => idsOf(list)[index] ?? String(index),
        overscan: 4,
        endThreshold: 15,
        keep: () => {
          const state = context.store.get();
          const ids = idsOf(list);
          const moving = state.moving?.key ?? null;
          const fresh =
            kept.ids === ids &&
            kept.moving === moving &&
            kept.stop === state.stop;
          if (!fresh) {
            const indexes = [moving, state.stop].flatMap((key) => {
              const index = key ? ids.indexOf(key) : -1;
              return index < 0 ? [] : [index];
            });
            kept = { ids, moving, stop: state.stop, indexes };
          }
          return kept.indexes;
        },
        onEnd: () => context.options().source.loadMore(list),
      });
      virtuals.set(list, virtual);
      return virtual;
    };
    const revealMoving = () => {
      const moving = context.store.get().moving;
      if (!moving || moving.pointer) {
        return;
      }
      for (const [list, virtual] of virtuals) {
        const index = idsOf(list).indexOf(moving.key);
        if (index >= 0) {
          virtual.scrollToIndex(index);
        }
      }
    };

    const columns = new Map<string, HTMLElement>();
    const columnAt = (x: number) => {
      for (const [list, el] of columns) {
        const rect = el.getBoundingClientRect();
        if (x >= rect.left && x <= rect.right) {
          return list;
        }
      }
      return null;
    };
    const listOf = (lists: TransferLists, key: string) =>
      Object.keys(lists).find((list) => lists[list].includes(key)) ?? null;
    const indexAt = (list: string, y: number, moving: number, size: number) => {
      const el = columns.get(list);
      if (!el) {
        return 0;
      }
      const offset = y - el.getBoundingClientRect().top + el.scrollTop;
      return resolveDropIndex(
        virtualFor(list).items(),
        offset,
        idsOf(list).length,
        moving < 0 ? null : moving,
        CARD_GAP,
        size,
      );
    };

    let refreshed: Partial<BoardState> = {};
    const refreshChanged = () => {
      const state = context.store.get();
      const everyList =
        refreshed.moving !== state.moving || refreshed.stop !== state.stop;
      for (const [list, virtual] of virtuals) {
        if (everyList || refreshed.lists?.[list] !== state.lists[list]) {
          virtual.refresh();
        }
      }
      refreshed = state;
    };

    let watch: DragWatch | null = null;
    const placeDragged = () => {
      const moving = context.store.get().moving;
      if (!watch || !moving?.pointer || moving.key !== watch.key) {
        return;
      }
      watch.started = true;
      const list = listOf(moving.lists, moving.key);
      if (list === null) {
        return;
      }
      const at = moving.lists[list].indexOf(moving.key);
      const index = indexAt(list, watch.middle, at, watch.size);
      if (at !== index) {
        transfer.moveTo(list, index);
      }
    };
    const watchDrag = (event: PointerEvent, key: string, card: Element) => {
      watch?.dispose();
      if (
        event.button !== 0 ||
        !event.isPrimary ||
        context.store.get().moving
      ) {
        return;
      }
      const pointerId = event.pointerId;
      const box = card.getBoundingClientRect();
      const grab = event.clientY - (box.top + box.height / 2);
      const dispose = () => {
        window.removeEventListener("pointermove", move, true);
        window.removeEventListener("pointerup", release, true);
        window.removeEventListener("pointercancel", release, true);
        watch = null;
      };
      const move = (moved: PointerEvent) => {
        if (watch && moved.pointerId === pointerId) {
          watch.middle = moved.clientY - grab;
        }
      };
      const release = (released: PointerEvent) => {
        if (released.pointerId !== pointerId) {
          return;
        }
        const moving = context.store.get().moving;
        const shown =
          moving?.pointer && moving.key === key
            ? listOf(moving.lists, key)
            : undefined;
        const elsewhere =
          shown !== undefined && columnAt(released.clientX) !== shown;
        if (released.type === "pointerup" && elsewhere) {
          transfer.cancel();
        }
        dispose();
      };
      window.addEventListener("pointermove", move, true);
      window.addEventListener("pointerup", release, true);
      window.addEventListener("pointercancel", release, true);
      watch = {
        key,
        middle: event.clientY - grab,
        size: box.height + CARD_GAP,
        started: false,
        dispose,
      };
    };

    context.onDestroy(
      context.store.subscribe(() => {
        // The lanes refresh first, so a drag reads the measured positions of the order it is placed in.
        refreshChanged();
        placeDragged();
        if (watch?.started && !context.store.get().moving) {
          watch.dispose();
        }
        revealMoving();
      }),
    );
    context.onDestroy(() => watch?.dispose());

    const bindColumn = (el: HTMLElement, list: string) => {
      columns.set(list, el);
      const cleanups = [
        transfer.bindList(el, list),
        virtualFor(list).connect(el),
      ];
      return () => {
        if (columns.get(list) === el) {
          columns.delete(list);
        }
        cleanups.forEach((cleanup) => cleanup());
      };
    };
    const setList = (list: string, ids: string[]) =>
      context.store.set({
        lists: { ...context.store.get().lists, [list]: ids },
      });
    const command = (
      event: KeyboardEvent,
      key: string,
      el: HTMLElement | undefined,
    ): boolean =>
      !context.store.get().moving &&
      runCardKey(event, key, el, context.options().onCommand);
    return {
      roving,
      transfer,
      closed,
      listIds,
      command,
      virtualFor,
      bindColumn,
      watchDrag,
      setList,
    };
  },
  slots: (slot) => ({
    column: slot<{ value: string }, { ids: string[] }>({
      props: { value: "string" },
      state: (state, { key, api }) => ({
        ids: api.listIds(state, key),
      }),
      attrs: (state, { key, api }) => ({
        "data-closed": api.closed(state, key) ? "" : undefined,
      }),
      bind: (el, { api, key }) => api.bindColumn(el, key),
    }),
    card: slot<{ value: string }>({
      props: { value: "string" },
      attrs: (state, { key, props, api }) => ({
        tabindex: api.roving.tabIndex(state, { key, props }),
        "data-moving": api.transfer.moving(state, key) ? "" : undefined,
        "data-dragging": api.transfer.dragging(state, key) ? "" : undefined,
      }),
      on: {
        keydown: (event, { el, api, key }) => {
          if (api.command(event, key, el) || api.transfer.keydown(event, key)) {
            return;
          }
          if (el) {
            api.roving.keydown(event, el);
          }
        },
        dragstart: (event) => event.preventDefault(),
        pointerdown: (event, { el, api, key }) => {
          const control =
            event.target instanceof Element
              ? event.target.closest(CARD_CONTROL)
              : null;
          if ((control && !control.matches(CARD_HANDLE)) || !el) {
            return;
          }
          api.watchDrag(event, key, el);
          api.transfer.pointerdown(event, key);
        },
      },
      bind: (el, part) => {
        const cleanups = [
          part.api.roving.bind(el, part),
          part.api.transfer.bindItem(el, part.key),
        ];
        return () => cleanups.forEach((cleanup) => cleanup());
      },
    }),
  }),
});
