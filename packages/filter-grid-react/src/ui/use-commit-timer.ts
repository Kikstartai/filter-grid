"use client";

import { useEffect, useRef } from "react";

export const TYPING_COMMIT_MS = 400;

// Typing commits once the keys pause, so a value applies without an Apply button and without a request per key.
export function useCommitTimer(): {
  schedule: (commit: () => void) => void;
  cancel: () => void;
} {
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancel = () => {
    if (pending.current !== null) {
      clearTimeout(pending.current);
      pending.current = null;
    }
  };
  useEffect(() => cancel, []);
  return {
    schedule: (commit) => {
      cancel();
      pending.current = setTimeout(() => {
        pending.current = null;
        commit();
      }, TYPING_COMMIT_MS);
    },
    cancel,
  };
}
