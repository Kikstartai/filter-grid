import { describe, expect, test } from "bun:test";

import {
  createCommitTimer,
  TYPING_COMMIT_MS,
  type CommitClock,
} from "./use-commit-timer.ts";

interface FakeTimer {
  at: number;
  run: () => void;
  id: number;
}

function createFakeClock() {
  let now = 0;
  let timers: FakeTimer[] = [];
  let next = 0;
  const clock: CommitClock = {
    set: (run, ms) => {
      next += 1;
      timers.push({ at: now + ms, run, id: next });
      return next;
    },
    clear: (handle) => {
      timers = timers.filter((timer) => timer.id !== handle);
    },
  };
  const advance = (ms: number) => {
    now += ms;
    const due = timers.filter((timer) => timer.at <= now);
    timers = timers.filter((timer) => timer.at > now);
    for (const timer of due) {
      timer.run();
    }
  };
  return { clock, advance };
}

describe("the typing commit timer", () => {
  test("thirteen quick keys commit once, 400 ms after the last", () => {
    const { clock, advance } = createFakeClock();
    const timer = createCommitTimer(clock);
    const commits: string[] = [];
    const text = "mokini mandla";
    for (let at = 1; at <= text.length; at += 1) {
      const typed = text.slice(0, at);
      timer.schedule(() => commits.push(typed));
      advance(50);
    }
    advance(TYPING_COMMIT_MS - 51);
    expect(commits).toEqual([]);
    advance(1);
    expect(commits).toEqual(["mokini mandla"]);
  });

  test("Enter commits at once and drops the pending commit", () => {
    const { clock, advance } = createFakeClock();
    const timer = createCommitTimer(clock);
    const commits: string[] = [];
    timer.schedule(() => commits.push("mok"));
    timer.flush(() => commits.push("mokini"));
    expect(commits).toEqual(["mokini"]);
    advance(TYPING_COMMIT_MS);
    expect(commits).toEqual(["mokini"]);
  });

  test("a change from outside drops the pending commit, and closing runs it", () => {
    const { clock, advance } = createFakeClock();
    const timer = createCommitTimer(clock);
    const commits: string[] = [];
    timer.schedule(() => commits.push("dropped"));
    timer.cancel();
    advance(TYPING_COMMIT_MS);
    expect(commits).toEqual([]);
    timer.schedule(() => commits.push("kept"));
    timer.runPending();
    expect(commits).toEqual(["kept"]);
    advance(TYPING_COMMIT_MS);
    expect(commits).toEqual(["kept"]);
  });
});
