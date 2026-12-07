"use client";

import { useEffect, useState } from "react";

export const TYPING_COMMIT_MS = 400;

export interface CommitClock {
  set: (run: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
}

export interface CommitTimer {
  schedule: (commit: () => void) => void;
  flush: (commit: () => void) => void;
  cancel: () => void;
  runPending: () => void;
}

interface Pending {
  handle: unknown;
  commit: () => void;
}

const BROWSER_CLOCK: CommitClock = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export function createCommitTimer(
  clock: CommitClock = BROWSER_CLOCK,
): CommitTimer {
  let pending: Pending | null = null;
  const cancel = () => {
    if (pending !== null) {
      clock.clear(pending.handle);
      pending = null;
    }
  };
  return {
    schedule: (commit) => {
      cancel();
      pending = {
        commit,
        handle: clock.set(() => {
          pending = null;
          commit();
        }, TYPING_COMMIT_MS),
      };
    },
    flush: (commit) => {
      cancel();
      commit();
    },
    cancel,
    runPending: () => {
      const last = pending;
      cancel();
      last?.commit();
    },
  };
}

// Typing commits once the keys pause; a change from outside (Clear all, another operator) drops the pending commit, and closing the editor runs it.
export function useCommitTimer(outside: string): CommitTimer {
  const [timer] = useState(() => createCommitTimer());
  useEffect(() => () => timer.runPending(), [timer]);
  useEffect(() => timer.cancel, [timer, outside]);
  return timer;
}
