import { afterEach, describe, expect, test } from "bun:test";

import { createHistoryGuard, type GuardedSession } from "./history-guard.ts";

interface Entry {
  state: unknown;
  href: string;
}

type PopListener = (event: PopStateEvent) => void;

function installWindow(href: string) {
  const entries: Entry[] = [{ state: null, href }];
  let at = 0;
  const listeners = new Set<PopListener>();
  const pops: string[] = [];
  const go = (delta: number) => {
    setTimeout(() => {
      at += delta;
      pops.push(entries[at].href);
      let stopped = false;
      const event = {
        state: entries[at].state,
        stopImmediatePropagation: () => {
          stopped = true;
        },
      } as unknown as PopStateEvent;
      for (const listener of listeners) {
        if (!stopped) {
          listener(event);
        }
      }
    }, 0);
  };
  const fake = {
    history: {
      get state() {
        return entries[at].state;
      },
      get length() {
        return entries.length;
      },
      pushState: (state: unknown, _: string, url?: string) => {
        entries.splice(at + 1);
        entries.push({ state, href: url ?? entries[at].href });
        at += 1;
      },
      replaceState: (state: unknown, _: string, url?: string) => {
        entries[at] = { state, href: url ?? entries[at].href };
      },
      go,
      back: () => go(-1),
    },
    location: {
      get href() {
        return entries[at].href;
      },
    },
    addEventListener: (_: string, listener: PopListener) => {
      listeners.add(listener);
    },
    removeEventListener: (_: string, listener: PopListener) => {
      listeners.delete(listener);
    },
    requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
    setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
    clearTimeout: (timer: ReturnType<typeof setTimeout>) => clearTimeout(timer),
  };
  Object.assign(globalThis, { window: fake });
  return {
    fake,
    pops,
    current: () => entries[at].href,
    count: () => entries.length,
  };
}

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 50));
}

function createSession(): GuardedSession & { drafts: number } {
  const session = {
    drafts: 1,
    hasDrafts: () => session.drafts > 0,
    subscribe: () => () => undefined,
    holdLeave: () => false,
  };
  return session;
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, "window");
});

describe("the history guard", () => {
  test("release steps back off the copy it pushed", async () => {
    const page = installWindow("http://grid.test/?a=1");
    const guard = createHistoryGuard();
    const stop = guard.start(createSession());
    await settle();
    expect(page.count()).toBe(2);
    await guard.release();
    stop();
    expect(page.current()).toBe("http://grid.test/?a=1");
    expect(page.pops).toEqual(["http://grid.test/?a=1"]);
  });

  test("release never steps back once a newer entry sits on the copy", async () => {
    const page = installWindow("http://grid.test/?a=1");
    const guard = createHistoryGuard();
    const session = createSession();
    const stop = guard.start(session);
    await settle();
    session.drafts = 0;
    page.fake.history.pushState(null, "", "http://grid.test/?a=2");
    expect(guard.release()).toBeNull();
    await settle();
    stop();
    expect(page.current()).toBe("http://grid.test/?a=2");
    expect(page.pops).toEqual([]);
  });

  test("release never steps back once the copy's URL was replaced", async () => {
    const page = installWindow("http://grid.test/?a=1");
    const guard = createHistoryGuard();
    const stop = guard.start(createSession());
    await settle();
    const state: unknown = page.fake.history.state;
    page.fake.history.replaceState(state, "", "http://grid.test/?a=3");
    expect(guard.release()).toBeNull();
    await settle();
    stop();
    expect(page.current()).toBe("http://grid.test/?a=3");
    expect(page.pops).toEqual([]);
  });
});
