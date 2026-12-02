import type { DataSource } from "./data-source.ts";
import { labelKey } from "./format.ts";
import { getField, hasFixedValues } from "./grid-def.ts";
import type { QueryStore } from "./query-store.ts";
import { createStore, type Listener } from "./store.ts";

export interface LabelStore {
  getState: () => Record<string, string>;
  subscribe: (listener: Listener) => () => void;
  remember: (field: string, value: string, label: string) => void;
}

export function createLabelStore(
  store: QueryStore,
  source: DataSource,
): LabelStore {
  const labels = createStore<Record<string, string>>({});
  const requested = new Set<string>();
  let started = false;
  const remember = (field: string, value: string, label: string) => {
    const key = labelKey(field, value);
    if (labels.get()[key] !== label) {
      labels.set({ ...labels.get(), [key]: label });
    }
  };
  const resolve = async (field: string, value: string) => {
    if (!source.features.options) {
      return;
    }
    try {
      const options = await source.fetchOptions(
        field,
        { value },
        new AbortController().signal,
      );
      const match = options.find((option) => option.value === value);
      if (match) {
        remember(field, value, match.label);
      }
    } catch {
      requested.delete(labelKey(field, value));
    }
  };
  const request = (field: string, value: string) => {
    const key = labelKey(field, value);
    if (!requested.has(key) && labels.get()[key] === undefined) {
      requested.add(key);
      void resolve(field, value);
    }
  };
  const requestSelected = () => {
    for (const filter of store.getQuery().filters) {
      const field = getField(store.def, filter.field);
      if (field && !hasFixedValues(field) && "values" in filter) {
        for (const value of filter.values) {
          if (value !== null) {
            request(filter.field, value);
          }
        }
      }
    }
  };
  return {
    getState: labels.get,
    subscribe: (listener) => {
      if (!started) {
        started = true;
        store.subscribe(requestSelected);
        requestSelected();
      }
      return labels.subscribe(listener);
    },
    remember,
  };
}
