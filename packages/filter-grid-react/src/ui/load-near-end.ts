"use client";

import { useEffect, type RefObject } from "react";

import type { RowsState } from "@kikstart/filter-grid";

export type NearEndObserverFactory = (
  callback: IntersectionObserverCallback,
  options: IntersectionObserverInit,
) => Pick<IntersectionObserver, "observe" | "disconnect">;

export const NEAR_END_OPTIONS: IntersectionObserverInit = {
  rootMargin: "0px 0px 50% 0px",
};

function createObserver(
  callback: IntersectionObserverCallback,
  options: IntersectionObserverInit,
) {
  return new IntersectionObserver(callback, options);
}

export function watchNearEnd(
  target: Element,
  onNear: () => void,
  create: NearEndObserverFactory = createObserver,
): () => void {
  const observer = create((entries) => {
    if (entries.some((entry) => entry.isIntersecting)) {
      onNear();
    }
  }, NEAR_END_OPTIONS);
  observer.observe(target);
  return () => observer.disconnect();
}

export function toNearEndKey(state: RowsState): number | null {
  if (state.status !== "idle" || !state.hasNext) {
    return null;
  }
  return state.pages;
}

// An observer reports only crossings, so each settled page observes afresh to get the initial entry that fills a tall screen.
export function useLoadNearEnd(
  target: RefObject<Element | null>,
  key: number | null,
  loadMore: () => void,
): void {
  useEffect(() => {
    const element = target.current;
    if (key === null || !element) {
      return;
    }
    return watchNearEnd(element, loadMore);
  }, [target, key, loadMore]);
}
