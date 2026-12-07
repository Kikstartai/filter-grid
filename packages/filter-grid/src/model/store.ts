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

// A data store works only while something reads it: the first subscriber starts it, and the last one to leave stops it.
export function subscribeOnDemand(
  subscribe: (listener: Listener) => () => void,
  start: () => () => void,
): (listener: Listener) => () => void {
  let readers = 0;
  let stop: (() => void) | null = null;
  return (listener) => {
    const unsubscribe = subscribe(listener);
    readers += 1;
    if (readers === 1) {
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
      if (readers === 0) {
        stop?.();
        stop = null;
      }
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
