export type Listener = () => void;

export interface Emitter {
  emit: () => void;
  add: (listener: Listener) => () => void;
}

export function createEmitter(): Emitter {
  const listeners = new Set<Listener>();
  return {
    emit: () => listeners.forEach((listener) => listener()),
    add: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export interface Store<T> {
  get: () => T;
  set: (next: T) => void;
  subscribe: (listener: Listener) => () => void;
}

export function subscribeOnDemand(
  subscribe: (listener: Listener) => () => void,
  start: () => () => void,
): (listener: Listener) => () => void {
  let readers = 0;
  let stop: (() => void) | null = null;
  return (listener) => {
    const unsubscribe = subscribe(listener);
    readers += 1;
    if (readers === 1 && !stop) {
      stop = start();
    }
    let left = false;
    return () => {
      if (left) {
        return;
      }
      left = true;
      unsubscribe();
      readers -= 1;
      // React drops one layout's subscription before the next layout's arrives in the same commit, so the stop waits a microtask and a hand-over keeps the load in flight.
      queueMicrotask(() => {
        if (readers === 0 && stop) {
          stop();
          stop = null;
        }
      });
    };
  };
}

export function createStore<T>(initial: T): Store<T> {
  let state = initial;
  const emitter = createEmitter();
  return {
    get: () => state,
    set: (next) => {
      state = next;
      emitter.emit();
    },
    subscribe: emitter.add,
  };
}

interface ImmediateLoad {
  loaded: { value: unknown } | null;
  load: () => unknown;
}

// A promise from an `immediate` load is the application's async persistence, so the store restores it like any other, from that same promise.
export function loadImmediate(persistence: {
  immediate?: boolean;
  load: () => unknown;
}): ImmediateLoad {
  const value = persistence.immediate ? persistence.load() : undefined;
  if (!(value instanceof Promise)) {
    const loaded = persistence.immediate ? { value } : null;
    return { loaded, load: persistence.load };
  }
  value.catch(() => undefined);
  let pending: Promise<unknown> | null = value;
  return {
    loaded: null,
    load: () => {
      const first = pending;
      pending = null;
      return first ?? persistence.load();
    },
  };
}
