const MARK = "qgEditGuard";
const HOP_MS = 1000;

export interface GuardedSession {
  hasDrafts: () => boolean;
  subscribe: (listener: () => void) => () => void;
  holdLeave: (leave: () => void, stay: () => void) => boolean;
}

export interface HistoryGuard {
  start: (session: GuardedSession) => () => void;
  release: () => Promise<void> | null;
}

function readMark(state: unknown): unknown {
  return typeof state === "object" && state !== null
    ? (state as Record<string, unknown>)[MARK]
    : undefined;
}

// While drafts exist the page sits on a copy of its own history entry, so a Back lands on the same URL and can be asked about before anything is left.
export function createHistoryGuard(): HistoryGuard {
  const id = Math.random().toString(36).slice(2);
  const base = `${id}:base`;
  const copy = `${id}:copy`;
  let onCopy = false;
  let copyHref = "";
  let asking = false;
  let landed: (() => void) | null = null;

  const hop = (delta: number): Promise<void> =>
    new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        landed = null;
        resolve();
      }, HOP_MS);
      landed = () => {
        window.clearTimeout(timer);
        resolve();
      };
      window.history.go(delta);
    });

  const arm = () => {
    const state: unknown = window.history.state;
    const held = typeof state === "object" && state !== null ? state : {};
    window.history.replaceState({ ...held, [MARK]: base }, "");
    window.history.pushState({ ...held, [MARK]: copy }, "");
    copyHref = window.location.href;
    onCopy = true;
  };

  // A change pushed or replaced while on the copy leaves it behind, and stepping back from there would show an older URL than the grid.
  const stillOnCopy = () => {
    onCopy =
      onCopy &&
      readMark(window.history.state) === copy &&
      window.location.href === copyHref;
    return onCopy;
  };

  return {
    start: (session) => {
      let waiting = false;
      const armIfNeeded = () => {
        waiting = false;
        if (
          !stillOnCopy() &&
          !asking &&
          landed === null &&
          session.hasDrafts()
        ) {
          arm();
        }
      };
      // Arming waits for the paint, so the key press that made the first draft pays nothing for it.
      const follow = () => {
        if (stillOnCopy() || waiting) {
          return;
        }
        waiting = true;
        window.requestAnimationFrame(() => window.setTimeout(armIfNeeded, 0));
      };
      const pop = (event: PopStateEvent) => {
        if (landed !== null) {
          const done = landed;
          landed = null;
          event.stopImmediatePropagation();
          done();
          return;
        }
        if (!onCopy) {
          return;
        }
        onCopy = false;
        if (readMark(event.state) !== base) {
          return;
        }
        event.stopImmediatePropagation();
        asking = true;
        const held = session.holdLeave(
          () => {
            asking = false;
            window.history.back();
          },
          () => {
            void hop(1).then(() => {
              asking = false;
              onCopy = true;
            });
          },
        );
        if (!held) {
          asking = false;
          window.history.back();
        }
      };
      const stop = session.subscribe(follow);
      window.addEventListener("popstate", pop, true);
      follow();
      return () => {
        stop();
        window.removeEventListener("popstate", pop, true);
      };
    },
    release: () => {
      if (!stillOnCopy()) {
        return null;
      }
      onCopy = false;
      return hop(-1);
    },
  };
}
