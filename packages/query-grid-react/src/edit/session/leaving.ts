import { isPlainClick } from "../../components/row-features.tsx";
import { countParams } from "../../components/messages.tsx";
import type { PromptAnswer } from "../components/unsaved-prompt.tsx";
import type { Saving } from "./saving.ts";
import type { SessionCore } from "./session-core.ts";
import type { TextEditing } from "./text-editing.ts";

export interface LeavingDeps {
  text: TextEditing;
  saving: Saving;
}

export interface Leaving {
  holdLeave: (leave: () => void, stay?: () => void) => boolean;
  answerPrompt: (answer: PromptAnswer) => Promise<void>;
  watchQuery: () => () => void;
  listen: () => () => void;
}

function getLeavingLink(event: MouseEvent): HTMLAnchorElement | null {
  const plain = isPlainClick(event) && !event.defaultPrevented;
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
  { text, saving }: LeavingDeps,
): Leaving {
  const { drafts, query } = core;
  const hasDrafts = () => drafts.getSummary().changes > 0;

  const holdLeave = (leave: () => void, stay: () => void = () => undefined) => {
    text.end();
    if (!hasDrafts()) {
      return false;
    }
    core.patch({ prompt: { leave, stay } });
    return true;
  };

  const discard = () => {
    const changes = drafts.getSummary().changes;
    if (changes === 0 || core.status.get().saving) {
      return;
    }
    text.cancel();
    drafts.reset();
    core.patch({ notice: null, failure: null, prompt: null });
    const { messages, locale } = core.settings().text;
    core.announce(messages.editDiscarded(countParams(changes, locale)));
    core.onDiscard(changes);
  };

  const watchQuery = () => {
    let seen = query.getQuery();
    // The query is locked in Edit mode, so a change to it or a step out of Edit mode is a navigation, which the drafts do not survive.
    return query.subscribe(() => {
      const moved = query.getQuery() !== seen || !query.getEdit();
      seen = query.getQuery();
      if (moved) {
        discard();
      }
    });
  };

  return {
    holdLeave,
    watchQuery,
    answerPrompt: async (answer) => {
      const held = core.status.get().prompt;
      if (!held) {
        return;
      }
      core.patch({ prompt: null });
      if (answer === "keep") {
        held.stay();
        return;
      }
      if (answer === "discard") {
        drafts.reset();
        held.leave();
        return;
      }
      const saved = !hasDrafts() || (await saving.save(true));
      if (saved) {
        held.leave();
        return;
      }
      held.stay();
    },
    listen: () => {
      const stopQuery = watchQuery();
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
        stopQuery();
        window.removeEventListener("beforeunload", warn);
        document.removeEventListener("click", hold, true);
      };
    },
  };
}
