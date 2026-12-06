import type { DataSource } from "./data-source.ts";
import { labelKey } from "./format.ts";
import { getField, hasFixedValues, type FieldOption } from "./grid-def.ts";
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
  const pending = new Map<string, Set<string>>();
  let scheduled = false;
  let started = false;
  const rememberAll = (field: string, options: FieldOption[]) => {
    const known = labels.get();
    const changed = options.filter(
      (option) => known[labelKey(field, option.value)] !== option.label,
    );
    if (changed.length > 0) {
      labels.set({
        ...known,
        ...Object.fromEntries(
          changed.map((option) => [
            labelKey(field, option.value),
            option.label,
          ]),
        ),
      });
    }
  };
  const resolve = async (field: string, values: string[]) => {
    try {
      const options = await source.fetchOptions(
        field,
        { values },
        new AbortController().signal,
      );
      const asked = new Set(values);
      rememberAll(
        field,
        options.filter((option) => asked.has(option.value)),
      );
    } catch {
      for (const value of values) {
        requested.delete(labelKey(field, value));
      }
    }
  };
  // Every value asked for in one tick waits for the next microtask, so a field's missing labels are one request however many values the query holds.
  const flush = () => {
    scheduled = false;
    const batches = [...pending];
    pending.clear();
    for (const [field, values] of batches) {
      void resolve(field, [...values]);
    }
  };
  const request = (field: string, value: string) => {
    const key = labelKey(field, value);
    if (requested.has(key) || labels.get()[key] !== undefined) {
      return;
    }
    requested.add(key);
    const values = pending.get(field) ?? new Set<string>();
    values.add(value);
    pending.set(field, values);
    if (!scheduled) {
      scheduled = true;
      queueMicrotask(flush);
    }
  };
  const requestSelected = () => {
    if (!source.features.options) {
      return;
    }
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
    remember: (field, value, label) => rememberAll(field, [{ value, label }]),
  };
}
