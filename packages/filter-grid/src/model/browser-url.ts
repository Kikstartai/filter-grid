import type { DataSourceCapabilities } from "./capabilities.ts";
import type { HistoryWrite } from "./query-store.ts";

import {
  normalizeQueryString,
  replaceUrlValues,
  type UrlValues,
} from "./url-state.ts";

export const REPLACE_THROTTLE_MS = 250;

export interface UrlWindow {
  location: { pathname: string; search: string; hash: string };
  history: {
    pushState: (data: unknown, unused: string, url: string) => void;
    replaceState: (data: unknown, unused: string, url: string) => void;
  };
  navigation?: EventTarget;
  addEventListener: (type: "popstate", listener: () => void) => void;
  removeEventListener: (type: "popstate", listener: () => void) => void;
}

export interface BrowserUrl {
  read: () => string;
  subscribe: (onChange: () => void) => () => void;
  write: (values: UrlValues, history: HistoryWrite) => void;
}

interface EntryChange extends Event {
  navigationType?: string | null;
}

function readWindow(): UrlWindow {
  return window;
}

// The grid owns only its keys: it writes them into the address it finds, keeping every other parameter and the hash, and reads back only its own.
export function createBrowserUrl(
  capabilities: DataSourceCapabilities,
  prefix: string,
  getWindow: () => UrlWindow = readWindow,
): BrowserUrl {
  let snapshot: string | null = null;
  let pending: UrlValues | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let committing = false;

  const readOwn = () =>
    normalizeQueryString(capabilities, getWindow().location.search, prefix);

  const commit = (values: UrlValues, history: HistoryWrite) => {
    const view = getWindow();
    const { pathname, search, hash } = view.location;
    const next = replaceUrlValues(search, capabilities, prefix, values);
    const url = `${pathname}${next ? `?${next}` : ""}${hash}`;
    committing = true;
    try {
      view.history[history === "push" ? "pushState" : "replaceState"](
        null,
        "",
        url,
      );
    } finally {
      committing = false;
    }
    snapshot = readOwn();
  };

  const flush = () => {
    const values = pending;
    pending = null;
    if (values) {
      commit(values, "replace");
    }
  };

  const tick = () => {
    timer = null;
    if (pending) {
      flush();
      timer = setTimeout(tick, REPLACE_THROTTLE_MS);
    }
  };

  return {
    read: () => {
      snapshot ??= readOwn();
      return snapshot;
    },
    subscribe: (onChange) => {
      const view = getWindow();
      const pathname = view.location.pathname;
      // A router may write the address of a client navigation only after the page's first render, so the address is read again once the grid listens.
      snapshot = readOwn();
      let burst: "carry" | "drop" | "wait" | null = null;
      const handle = () => {
        const landing = burst;
        if (landing === null) {
          return;
        }
        burst = null;
        if (view.location.pathname !== pathname) {
          pending = null;
          return;
        }
        // A router's echo of the grid's last write leaves a waiting replace on its tick; any other replace is that writer's state, which supersedes it.
        if (landing === "wait") {
          if (readOwn() === snapshot) {
            return;
          }
          pending = null;
        }
        // Back and Forward leave the entry a throttled search was meant for; a new entry carries it at once and starts a fresh interval.
        if (landing === "drop") {
          pending = null;
        } else if (landing === "carry" && pending) {
          flush();
          if (timer) {
            clearTimeout(timer);
          }
          timer = setTimeout(tick, REPLACE_THROTTLE_MS);
        }
        snapshot = readOwn();
        onChange();
      };
      // The entry changes inside another writer's history call (Next's router writes from an insertion effect), so the grid answers only after that call returns.
      const listener = (event?: EntryChange) => {
        // The grid's own write already holds its state, and answering it would flush a throttled replace early.
        if (committing) {
          return;
        }
        if (burst === null) {
          queueMicrotask(handle);
        }
        if (!event || event.navigationType === "traverse") {
          burst = "drop";
        } else if (event.navigationType === "push") {
          burst = "carry";
        } else if (burst === null) {
          burst = "wait";
        }
      };
      const onPop = () => listener();
      const stop = () => {
        burst = null;
        pending = null;
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
      };
      if (view.navigation) {
        view.navigation.addEventListener("currententrychange", listener);
        return () => {
          stop();
          view.navigation?.removeEventListener("currententrychange", listener);
        };
      }
      view.addEventListener("popstate", onPop);
      return () => {
        stop();
        view.removeEventListener("popstate", onPop);
      };
    },
    write: (values, history) => {
      if (history === "push") {
        pending = null;
        commit(values, "push");
        return;
      }
      if (timer) {
        pending = values;
        return;
      }
      commit(values, "replace");
      timer = setTimeout(tick, REPLACE_THROTTLE_MS);
    },
  };
}
