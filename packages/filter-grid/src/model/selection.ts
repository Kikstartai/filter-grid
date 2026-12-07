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

// The selection a layout reports: its own rows, and every matching row only while each loaded row stays selected, so unticking one row or a new query ends it.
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
