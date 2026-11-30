import type { GuardedChange } from "@kikstart/query-grid";

import type { HistoryGuard } from "./history-guard.ts";
import type { Saving } from "./saving.ts";
import type { SessionCore } from "./session-core.ts";
import type { TextEditing } from "./text-editing.ts";

export type PromptAnswer = "save" | "discard" | "keep";

export interface LeavingDeps {
  text: TextEditing;
  saving: Saving;
  history: HistoryGuard;
}

export interface Leaving {
  guard: (change: GuardedChange) => boolean;
  holdLeave: (leave: () => void, stay?: () => void) => boolean;
  answerPrompt: (answer: PromptAnswer) => Promise<void>;
  listen: () => () => void;
}

function getLeavingLink(event: MouseEvent): HTMLAnchorElement | null {
  const plain =
    event.button === 0 &&
    !event.defaultPrevented &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    !event.altKey;
  const link =
    plain && event.target instanceof Element
      ? event.target.closest("a[href]")
      : null;
  if (
    !(link instanceof HTMLAnchorElement) ||
    link.target === "_blank" ||
    link.hasAttribute("download")
  ) {
    return null;
  }
  const next = new URL(link.href, window.location.href);
  const stays =
    next.origin === window.location.origin &&
    next.pathname === window.location.pathname;
  return stays ? null : link;
}

export function createLeaving(
  core: SessionCore,
  { text, saving, history }: LeavingDeps,
): Leaving {
  const { drafts } = core;
  const hasDrafts = () => drafts.getSummary().changes > 0;
  let applying = false;

  const applyHeld = (change: GuardedChange) => {
    applying = true;
    try {
      change.apply();
    } finally {
      applying = false;
    }
  };

  const holdLeave = (leave: () => void, stay: () => void = () => undefined) => {
    text.end();
    if (!hasDrafts()) {
      return false;
    }
    core.patch({ prompt: { apply: leave, cancel: stay } });
    return true;
  };

  return {
    guard: (change) => {
      if (applying) {
        return true;
      }
      text.end();
      if (!hasDrafts()) {
        return true;
      }
      core.patch({ prompt: change });
      return false;
    },
    holdLeave,
    answerPrompt: async (answer) => {
      const change = core.status.get().prompt;
      if (!change) {
        return;
      }
      core.patch({ prompt: null });
      if (answer === "keep") {
        change.cancel();
        return;
      }
      if (answer === "discard") {
        drafts.reset();
        await history.release();
        applyHeld(change);
        return;
      }
      const saved = !hasDrafts() || (await saving.save(true));
      if (saved) {
        applyHeld(change);
        return;
      }
      change.cancel();
    },
    listen: () => {
      const stopHistory = history.start({
        hasDrafts,
        subscribe: drafts.subscribe,
        holdLeave,
      });
      const warn = (event: BeforeUnloadEvent) => {
        if (hasDrafts()) {
          event.preventDefault();
        }
      };
      const hold = (event: MouseEvent) => {
        const link = getLeavingLink(event);
        // Once the drafts are saved or discarded the same click runs again and nothing holds it, so a router link stays a client navigation.
        const held = link !== null && holdLeave(() => link.click());
        if (held) {
          event.preventDefault();
          event.stopPropagation();
        }
      };
      window.addEventListener("beforeunload", warn);
      document.addEventListener("click", hold, true);
      return () => {
        stopHistory();
        window.removeEventListener("beforeunload", warn);
        document.removeEventListener("click", hold, true);
      };
    },
  };
}
