import { describe, expect, test } from "bun:test";

import { createMemoryDataSource } from "./memory-source.fixture.ts";

import { TEST_GRID_DEF } from "./fields.fixture.ts";
import { settle } from "./grid-def.fixture.ts";
import {
  createBrowserUrl,
  REPLACE_THROTTLE_MS,
  type UrlWindow,
} from "./browser-url.ts";

const CAPABILITIES = createMemoryDataSource(TEST_GRID_DEF, []).capabilities;

interface Entry {
  url: string;
}

class FakeWindow implements UrlWindow {
  entries: Entry[];
  at = 0;
  writes: string[] = [];
  depth = 0;
  writeDepths: number[] = [];
  navigation: EventTarget | undefined = new EventTarget();
  private popTarget = new EventTarget();

  constructor(url: string) {
    this.entries = [{ url }];
  }

  get location() {
    const url = new URL(this.entries[this.at].url, "https://grid.test");
    return { pathname: url.pathname, search: url.search, hash: url.hash };
  }

  history = {
    pushState: (_data: unknown, _unused: string, url: string) => {
      this.writes.push(`push ${url}`);
      this.inCall(() => this.go({ url }, "push"));
    },
    replaceState: (_data: unknown, _unused: string, url: string) => {
      this.writes.push(`replace ${url}`);
      this.inCall(() => {
        this.entries[this.at] = { url };
        this.emit("replace");
      });
    },
  };

  inCall(run: () => void) {
    this.writeDepths.push(this.depth);
    this.depth += 1;
    try {
      run();
    } finally {
      this.depth -= 1;
    }
  }

  go(entry: Entry, navigationType: "push") {
    this.entries = [...this.entries.slice(0, this.at + 1), entry];
    this.at += 1;
    this.emit(navigationType);
  }

  back() {
    this.at -= 1;
    this.emit("traverse");
    this.popTarget.dispatchEvent(new Event("popstate"));
  }

  emit(navigationType: string) {
    const event = Object.assign(new Event("currententrychange"), {
      navigationType,
    });
    this.navigation?.dispatchEvent(event);
  }

  addEventListener(type: "popstate", listener: () => void) {
    this.popTarget.addEventListener(type, listener);
  }

  removeEventListener(type: "popstate", listener: () => void) {
    this.popTarget.removeEventListener(type, listener);
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function setup(start: string, prefix = "") {
  const view = new FakeWindow(start);
  const url = createBrowserUrl(CAPABILITIES, prefix, () => view);
  const seen: string[] = [];
  const changeDepths: number[] = [];
  const stop = url.subscribe(() => {
    seen.push(url.read());
    changeDepths.push(view.depth);
  });
  return { view, url, seen, changeDepths, stop };
}

describe("the browser URL", () => {
  test("it writes only the grid's keys, keeping every other parameter and the hash", () => {
    const { view, url } = setup("/orders?utm=mail&q=old#top");
    url.write({ q: "acme", "f.status.in": ["open", "done"] }, "push");
    expect(view.writes).toEqual([
      "push /orders?utm=mail&q=acme&f.status.in=open&f.status.in=done#top",
    ]);
    expect(url.read()).toBe("f.status.in=open&f.status.in=done&q=acme");
  });

  test("under a prefix it reads and writes only its own names", () => {
    const { view, url } = setup("/?q=stray&a.q=mine", "a");
    expect(url.read()).toBe("q=mine");
    url.write({ "a.q": null, "a.layout": "list" }, "push");
    expect(view.location.search).toBe("?q=stray&a.layout=list");
  });

  test("replaces are throttled, the last one landing after the pause", async () => {
    const { view, url } = setup("/");
    url.write({ q: "a" }, "replace");
    url.write({ q: "ac" }, "replace");
    url.write({ q: "acm" }, "replace");
    expect(view.writes).toEqual(["replace /?q=a"]);
    await wait(REPLACE_THROTTLE_MS + 50);
    expect(view.writes).toEqual(["replace /?q=a", "replace /?q=acm"]);
  });

  test("a push drops a waiting replace, since it carries the newer state", async () => {
    const { view, url } = setup("/");
    url.write({ q: "a" }, "replace");
    url.write({ q: "ab" }, "replace");
    url.write({ q: "ab", sort: "name.asc" }, "push");
    await wait(REPLACE_THROTTLE_MS + 50);
    expect(view.writes).toEqual(["replace /?q=a", "push /?q=ab&sort=name.asc"]);
  });

  test("Back drops a waiting replace and reports the entry it lands on", async () => {
    const { view, url, seen } = setup("/");
    url.write({ "f.status.in": ["open"] }, "push");
    url.write({ "f.status.in": ["open"], q: "a" }, "replace");
    url.write({ "f.status.in": ["open"], q: "ab" }, "replace");
    view.back();
    await wait(REPLACE_THROTTLE_MS + 50);
    expect(view.entries.map((entry) => entry.url)).toEqual([
      "/",
      "/?f.status.in=open&q=a",
    ]);
    expect(seen.at(-1)).toBe("");
  });

  test("another script's pushState keeps the grid's keys, and a waiting replace lands on the new entry", async () => {
    const { view, url, seen } = setup("/orders?f.status.in=open");
    url.write({ "f.status.in": ["open"], q: "a" }, "replace");
    url.write({ "f.status.in": ["open"], q: "ab" }, "replace");
    view.go({ url: "/orders?f.status.in=open&q=a&panel=help" }, "push");
    await settle();
    expect(view.location.search).toBe("?panel=help&f.status.in=open&q=ab");
    expect(seen.at(-1)).toBe("f.status.in=open&q=ab");
  });

  test("a change of pathname is not the grid's navigation", async () => {
    const { view, seen } = setup("/orders?q=a");
    view.go({ url: "/tasks?q=b" }, "push");
    await settle();
    expect(seen).toEqual([]);
  });

  test("without the Navigation API it follows popstate", async () => {
    const view = new FakeWindow("/?q=a");
    view.navigation = undefined;
    const url = createBrowserUrl(CAPABILITIES, "", () => view);
    const seen: string[] = [];
    url.subscribe(() => seen.push(url.read()));
    url.write({ q: "b" }, "push");
    expect(url.read()).toBe("q=b");
    view.back();
    await settle();
    expect(seen).toEqual(["q=a"]);
  });

  test("another writer's push gets no write and no change from the grid until it returns, then carries a waiting replace", async () => {
    const { view, url, seen, changeDepths } = setup("/orders");
    url.write({ q: "a" }, "replace");
    url.write({ q: "ab" }, "replace");
    view.writes = [];
    view.writeDepths = [];
    view.history.pushState(null, "", "/orders?q=a&router=1");
    expect(view.writes).toEqual(["push /orders?q=a&router=1"]);
    expect(seen).toEqual([]);
    await settle();
    expect(view.writes).toEqual([
      "push /orders?q=a&router=1",
      "replace /orders?router=1&q=ab",
    ]);
    expect(view.writeDepths).toEqual([0, 0]);
    expect(changeDepths.every((depth) => depth === 0)).toBe(true);
    expect(seen.at(-1)).toBe("q=ab");
  });

  test("another writer's replace leaves a waiting replace on its tick and reports no stale state", async () => {
    const { view, url, seen, changeDepths } = setup("/orders");
    url.write({ q: "a" }, "replace");
    url.write({ q: "ab" }, "replace");
    view.writes = [];
    view.history.replaceState(null, "", "/orders?q=a&router=1");
    expect(seen).toEqual([]);
    await settle();
    expect(view.writes).toEqual(["replace /orders?q=a&router=1"]);
    expect(changeDepths).toEqual([]);
    expect(seen).toEqual([]);
    await wait(REPLACE_THROTTLE_MS + 50);
    expect(view.writes).toEqual([
      "replace /orders?q=a&router=1",
      "replace /orders?router=1&q=ab",
    ]);
  });

  test("another writer's replace of the grid's keys supersedes a waiting replace", async () => {
    const { view, url, seen } = setup("/orders");
    url.write({ q: "a" }, "replace");
    url.write({ q: "ab" }, "replace");
    view.history.replaceState(null, "", "/orders?q=x");
    await settle();
    expect(seen).toEqual(["q=x"]);
    await wait(REPLACE_THROTTLE_MS + 50);
    expect(view.location.search).toBe("?q=x");
  });

  test("another writer's replace with nothing waiting is read back", async () => {
    const { view, seen } = setup("/orders?q=a");
    view.history.replaceState(null, "", "/orders?q=x");
    await settle();
    expect(seen).toEqual(["q=x"]);
  });

  test("a push that carries a waiting replace starts a fresh interval", async () => {
    const { view, url } = setup("/");
    url.write({ q: "a" }, "replace");
    await wait(REPLACE_THROTTLE_MS - 50);
    url.write({ q: "ab" }, "replace");
    view.history.pushState(null, "", "/?q=a&panel=help");
    await settle();
    url.write({ q: "abc" }, "replace");
    await wait(100);
    expect(view.location.search).toBe("?panel=help&q=ab");
    await wait(REPLACE_THROTTLE_MS);
    expect(view.location.search).toBe("?panel=help&q=abc");
  });

  test("two replaces in one task stay throttled while the grid listens", async () => {
    const { view, url, seen } = setup("/");
    url.write({ q: "a" }, "replace");
    url.write({ q: "ab" }, "replace");
    await settle();
    expect(view.writes).toEqual(["replace /?q=a"]);
    expect(seen).toEqual([]);
    await wait(REPLACE_THROTTLE_MS + 50);
    expect(view.writes).toEqual(["replace /?q=a", "replace /?q=ab"]);
  });

  test("a burst of entry changes is answered once", async () => {
    const { view, url, seen } = setup("/");
    url.write({ q: "a" }, "push");
    await settle();
    seen.length = 0;
    view.back();
    view.go({ url: "/?panel=help" }, "push");
    view.history.replaceState(null, "", "/?panel=help&router=1");
    await settle();
    expect(seen).toEqual([""]);
  });

  test("a push after Back in the same burst carries a waiting replace", async () => {
    const { view, url, seen } = setup("/");
    url.write({ q: "a" }, "push");
    url.write({ q: "ab" }, "replace");
    url.write({ q: "abc" }, "replace");
    view.back();
    view.go({ url: "/?panel=help" }, "push");
    await settle();
    expect(view.location.search).toBe("?panel=help&q=abc");
    expect(seen.at(-1)).toBe("q=abc");
  });

  test("a replace after Back in the same burst does not bring a waiting replace back", async () => {
    const { view, url, seen } = setup("/");
    url.write({ q: "a" }, "push");
    url.write({ q: "ab" }, "replace");
    url.write({ q: "abc" }, "replace");
    view.back();
    view.history.replaceState(null, "", "/?router=1");
    await settle();
    await wait(REPLACE_THROTTLE_MS + 50);
    expect(view.location.search).toBe("?router=1");
    expect(seen.at(-1)).toBe("");
  });

  test("unsubscribing with an entry change queued answers nothing afterwards", async () => {
    const { view, seen, stop } = setup("/?q=a");
    view.go({ url: "/?q=b" }, "push");
    stop();
    await settle();
    expect(seen).toEqual([]);
  });

  test("a pending replace dies with the subscription", async () => {
    const view = new FakeWindow("/?q=a");
    const url = createBrowserUrl(CAPABILITIES, "", () => view);
    const stop = url.subscribe(() => undefined);
    url.write({ q: "b" }, "replace");
    url.write({ q: "c" }, "replace");
    stop();
    view.go({ url: "/memory" }, "push");
    await wait(REPLACE_THROTTLE_MS + 50);
    expect(view.location.search).toBe("");
  });
});

test("an address a router writes after the first render is read when the grid listens", () => {
  const view = new FakeWindow("/");
  const url = createBrowserUrl(CAPABILITIES, "", () => view);
  expect(url.read()).toBe("");
  view.entries[0] = { url: "/?layout=board" };
  url.subscribe(() => undefined);
  expect(url.read()).toBe("layout=board");
});
