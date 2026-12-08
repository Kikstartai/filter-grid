import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import {
  canLoadMore,
  createGridSource,
  createQueryStore,
  createRowStore,
  defaultQuery,
  type DataSource,
  type GridRow,
  type RowsState,
} from "@kikstart/filter-grid";
import { createMemorySource } from "@kikstart/filter-grid/memory";

import { TEST_GRID_DEF, TEST_ROWS } from "./fields.fixture.ts";
import { watchNearEnd } from "./load-near-end.ts";

interface FakeObserver {
  report: (isIntersecting: boolean) => void;
  observed: Element[];
  options: IntersectionObserverInit | undefined;
  disconnected: boolean;
}

const fake: FakeObserver = {
  report: () => undefined,
  observed: [],
  options: undefined,
  disconnected: false,
};

class FakeIntersectionObserver {
  constructor(
    callback: IntersectionObserverCallback,
    options?: IntersectionObserverInit,
  ) {
    fake.options = options;
    fake.observed = [];
    fake.disconnected = false;
    fake.report = (isIntersecting) =>
      callback(
        [{ isIntersecting } as IntersectionObserverEntry],
        this as unknown as IntersectionObserver,
      );
  }

  observe(target: Element) {
    fake.observed.push(target);
  }

  disconnect() {
    fake.disconnected = true;
  }
}

const original = globalThis.IntersectionObserver;

beforeAll(() => {
  globalThis.IntersectionObserver =
    FakeIntersectionObserver as unknown as typeof IntersectionObserver;
});

afterAll(() => {
  globalThis.IntersectionObserver = original;
});

function toNearEndKey(state: RowsState): number | null {
  return canLoadMore(state) ? state.pages : null;
}

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe("watching the Load more link near the screen's end", () => {
  test("it watches the link half a screen below the viewport, loads only on an intersecting entry and stops on disconnect", () => {
    const link = {} as Element;
    let loads = 0;
    const stop = watchNearEnd(link, () => (loads += 1));
    expect(fake.options).toEqual({ rootMargin: "0px 0px 50% 0px" });
    expect(fake.observed).toEqual([link]);
    fake.report(false);
    expect(loads).toBe(0);
    fake.report(true);
    expect(loads).toBe(1);
    stop();
    expect(fake.disconnected).toBe(true);
  });
});

function createStores(fetchPage: DataSource["fetchPage"]) {
  const memory = createMemorySource(TEST_GRID_DEF, TEST_ROWS);
  const source: DataSource = {
    ...createGridSource(TEST_GRID_DEF, memory, { timeZone: "UTC" }),
    fetchPage,
  };
  const query = createQueryStore(
    TEST_GRID_DEF,
    source.capabilities,
    defaultQuery(TEST_GRID_DEF),
  );
  const rows = createRowStore(query, source, 2, {
    rows: TEST_ROWS.slice(0, 2),
    nextCursor: "next",
  });
  rows.subscribe(() => undefined);
  return rows;
}

describe("the key the watch restarts on", () => {
  test("each settled page gives a new key, so a link still within the margin loads one more page per observation until the last page", async () => {
    let served = 0;
    const rows = createStores(async () => {
      served += 1;
      return {
        rows: [{ ...TEST_ROWS[0], id: `extra-${served}` } as GridRow],
        nextCursor: served < 2 ? `page-${served}` : null,
      };
    });
    const keys: (number | null)[] = [toNearEndKey(rows.getState())];
    for (let step = 0; step < 4; step += 1) {
      const key = toNearEndKey(rows.getState());
      if (key === null) {
        break;
      }
      const stop = watchNearEnd({} as Element, rows.loadMore);
      fake.report(true);
      fake.report(true);
      keys.push(toNearEndKey(rows.getState()));
      stop();
      await settle();
      keys.push(toNearEndKey(rows.getState()));
    }
    expect(served).toBe(2);
    expect(keys).toEqual([1, null, 2, null, null]);
    expect(rows.getState().pages).toBe(3);
  });

  test("a refused page gives no key and loading more does nothing, so nothing loads on its own, and a retry asks again", async () => {
    let refuse = true;
    const rows = createStores(async () => {
      if (refuse) {
        throw new Error("down");
      }
      return { rows: [], nextCursor: "after" };
    });
    rows.loadMore();
    await settle();
    expect(rows.getState().status).toBe("error");
    expect(toNearEndKey(rows.getState())).toBeNull();
    refuse = false;
    rows.loadMore();
    await settle();
    expect(rows.getState().status).toBe("error");
    rows.retry();
    await settle();
    expect(rows.getState()).toMatchObject({ status: "idle", error: null });
    expect(toNearEndKey(rows.getState())).toBe(2);
  });
});
