"use client";

import { useEffect, useRef } from "react";

export const TYPING_COMMIT_MS = 400;

interface Pending {
  timeout: ReturnType<typeof setTimeout>;
  commit: () => void;
}

// Typing commits once the keys pause; a change from outside (Clear all, another operator) drops the pending commit, and closing the editor runs it.
export function useCommitTimer(outside: string): {
  schedule: (commit: () => void) => void;
  cancel: () => void;
} {
  const pending = useRef<Pending | null>(null);
  const cancel = () => {
    if (pending.current !== null) {
      clearTimeout(pending.current.timeout);
      pending.current = null;
    }
  };
  useEffect(
    () => () => {
      const last = pending.current;
      if (last !== null) {
        clearTimeout(last.timeout);
        pending.current = null;
        last.commit();
      }
    },
    [],
  );
  useEffect(() => cancel, [outside]);
  return {
    schedule: (commit) => {
      cancel();
      pending.current = {
        commit,
        timeout: setTimeout(() => {
          pending.current = null;
          commit();
        }, TYPING_COMMIT_MS),
      };
    },
    cancel,
  };
}
