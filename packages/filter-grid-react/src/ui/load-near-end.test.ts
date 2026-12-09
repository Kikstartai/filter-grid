import { afterAll, beforeAll, describe, expect, test } from "bun:test";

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
