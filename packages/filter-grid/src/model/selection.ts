import { createStore, type Listener } from "./store.ts";

export interface SelectionState {
  ids: string[];
  allMatching: boolean;
}

export interface SelectionStore {
  get: () => SelectionState;
  subscribe: (listener: Listener) => () => void;
  isSelected: (id: string) => boolean;
  press: (id: string, order: string[], extend: boolean) => void;
  toggleAll: (order: string[]) => void;
  selectMatching: () => void;
  clear: () => void;
}

const NONE: SelectionState = { ids: [], allMatching: false };

const idSets = new WeakMap<string[], Set<string>>();

function readIdSet(ids: string[]): Set<string> {
  const known = idSets.get(ids) ?? new Set(ids);
  idSets.set(ids, known);
  return known;
}

// How many of the rows a view has loaded are ticked: the selection may also hold rows only another view has loaded.
export function countLoaded(
  { ids, allMatching }: SelectionState,
  order: string[],
): number {
  if (allMatching) {
    return order.length;
  }
  const selected = readIdSet(ids);
  return order.filter((id) => selected.has(id)).length;
}

export interface MatchingOffer {
  grouped: boolean;
  hasNext: boolean;
  selected: number;
  loaded: number;
}

// "Select all matching" is offered once every loaded row is selected and more rows match, never over groups, whose rows load per group.
export function canSelectMatching(offer: MatchingOffer): boolean {
  return (
    !offer.grouped &&
    offer.hasNext &&
    offer.selected > 0 &&
    offer.selected === offer.loaded
  );
}

export interface MatchingRoom {
  grouped: boolean;
  hasNext: boolean;
  pages?: number;
}

// Whether this query can offer every matching row at some point, so the bar keeps the offer's place before it is made and after the last page has loaded.
export function mayOfferMatching(room: MatchingRoom): boolean {
  return !room.grouped && (room.hasNext || (room.pages ?? 0) > 1);
}

export type SelectAllState = boolean | "indeterminate";

export interface LoadedSelection {
  selected: number;
  loaded: number;
}

export function readSelectAll(selection: LoadedSelection): SelectAllState {
  const { selected, loaded } = selection;
  if (loaded === 0 || selected === 0) {
    return false;
  }
  return selected === loaded ? true : "indeterminate";
}

interface RangeAnchor {
  id: string;
  base: string[];
}

function listRange(order: string[], from: string, to: string): string[] {
  const ends = [order.indexOf(from), order.indexOf(to)];
  return order.slice(Math.min(...ends), Math.max(...ends) + 1);
}

function addIds(ids: string[], added: string[]): string[] {
  const held = readIdSet(ids);
  return [...ids, ...added.filter((id) => !held.has(id))];
}

function dropIds(ids: string[], dropped: string[]): string[] {
  const gone = new Set(dropped);
  return ids.filter((id) => !gone.has(id));
}

// The one owner of what is selected. A view draws from it and reports each press with the ids it has loaded, in the order it shows them, so a view type switch changes nothing here.
export function createSelectionStore(): SelectionStore {
  const store = createStore<SelectionState>(NONE);
  let anchor: RangeAnchor | null = null;
  const change = (ids: string[], next: RangeAnchor | null) => {
    anchor = next;
    store.set({ ids, allMatching: false });
  };
  const toggle = (id: string, order: string[]) => {
    const { ids, allMatching } = store.get();
    const held = allMatching ? order : ids;
    const next = readIdSet(held).has(id) ? dropIds(held, [id]) : [...held, id];
    change(next, { id, base: next });
  };
  // A range keeps what was selected when it started. One whose first row this view has not loaded starts again at the row pressed.
  const extend = (id: string, order: string[]) => {
    const { ids, allMatching } = store.get();
    if (allMatching) {
      return;
    }
    const from =
      anchor && order.includes(anchor.id) ? anchor : { id, base: ids };
    change(addIds(from.base, listRange(order, from.id, id)), from);
  };
  const clear = () => {
    anchor = null;
    const { ids, allMatching } = store.get();
    if (allMatching || ids.length > 0) {
      store.set(NONE);
    }
  };
  return {
    get: store.get,
    subscribe: store.subscribe,
    isSelected: (id) => {
      const { ids, allMatching } = store.get();
      return allMatching || readIdSet(ids).has(id);
    },
    press: (id, order, isRange) =>
      isRange ? extend(id, order) : toggle(id, order),
    toggleAll: (order) => {
      const state = store.get();
      if (state.allMatching) {
        clear();
        return;
      }
      const every = countLoaded(state, order) === order.length;
      change(
        every ? dropIds(state.ids, order) : addIds(state.ids, order),
        null,
      );
    },
    selectMatching: () => {
      anchor = null;
      store.set({ ids: [], allMatching: true });
    },
    clear,
  };
}
