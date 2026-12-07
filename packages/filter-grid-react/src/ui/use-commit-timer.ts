"use client";

import { useEffect, useRef } from "react";

const TYPING_COMMIT_MS = 400;

interface Pending {
  timeout: ReturnType<typeof setTimeout>;
  commit: () => void;
}

// Typing commits once the keys pause; a change from outside (Clear all, another operator) drops the pending commit, and closing the editor runs it.
export function useCommitTimer(outside: string): {
  schedule: (commit: () => void) => void;
  flush: (commit: () => void) => void;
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
      cancel();
      last?.commit();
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
    flush: (commit) => {
      cancel();
      commit();
    },
  };
}
