import { createStore, type Listener } from "./store.ts";

export interface SelectionState {
  ids: string[];
  allMatching: boolean;
  key: number;
}

export interface SelectionStore {
  get: () => SelectionState;
  subscribe: (listener: Listener) => () => void;
  change: (ids: string[], loaded: number) => void;
  selectMatching: (ids: string[]) => void;
  clear: () => void;
  release: () => void;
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
  allMatching: boolean;
}

// Everything matching covers a page that has just loaded, before the view has ticked its rows.
export function readSelectAll(selection: LoadedSelection): SelectAllState {
  const { selected, loaded, allMatching } = selection;
  if (loaded === 0 || selected === 0) {
    return false;
  }
  return allMatching || selected === loaded ? true : "indeterminate";
}

export function createSelectionStore(): SelectionStore {
  const store = createStore<SelectionState>({
    ids: [],
    allMatching: false,
    key: 0,
  });
  return {
    get: store.get,
    subscribe: store.subscribe,
    change: (ids, loaded) => {
      const current = store.get();
      const allMatching =
        current.allMatching && ids.length > 0 && ids.length === loaded;
      store.set({ ...current, ids, allMatching });
    },
    selectMatching: (ids) =>
      store.set({ ...store.get(), ids, allMatching: true }),
    clear: () =>
      store.set({ ids: [], allMatching: false, key: store.get().key + 1 }),
    release: () => store.set({ ...store.get(), ids: [], allMatching: false }),
  };
}
