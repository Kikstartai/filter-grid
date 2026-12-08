"use client";

import { useEffect, type RefObject } from "react";

export function watchNearEnd(target: Element, onNear: () => void): () => void {
  const observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        onNear();
      }
    },
    { rootMargin: "0px 0px 50% 0px" },
  );
  observer.observe(target);
  return () => observer.disconnect();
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
