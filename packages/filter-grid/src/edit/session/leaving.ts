import { isPlainClick } from "../../model/modifier-keys.ts";
import type { Saving } from "./saving.ts";
import type { SessionCore } from "./session-core.ts";
import type { TextEditing } from "../../ui/text-editing.ts";

export type PromptAnswer = "save" | "discard" | "keep";

export interface LeavingDeps {
  text: TextEditing;
  saving: Saving;
}

export interface Leaving {
  holdLeave: (leave: () => void) => boolean;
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

export interface LeavePrompt {
  leave: () => void;
}

export interface LeaveAnswerDeps {
  hasDrafts: () => boolean;
  dropDrafts: () => boolean;
  save: () => Promise<boolean>;
}

export async function answerLeavePrompt(
  answer: PromptAnswer,
  held: LeavePrompt,
  { hasDrafts, dropDrafts, save }: LeaveAnswerDeps,
): Promise<void> {
  if (answer === "keep") {
    return;
  }
  if (answer === "discard") {
    if (dropDrafts()) {
      held.leave();
    }
    return;
  }
  if (!hasDrafts() || (await save())) {
    held.leave();
  }
}

export interface PageLeaveDeps {
  isDirty: () => boolean;
  holdLeave: (leave: () => void) => boolean;
}

export function listenPageLeave({
  isDirty,
  holdLeave,
}: PageLeaveDeps): () => void {
  const warn = (event: BeforeUnloadEvent) => {
    if (isDirty()) {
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
    window.removeEventListener("beforeunload", warn);
    document.removeEventListener("click", hold, true);
  };
}

export function createLeaving(
  core: SessionCore,
  { text, saving }: LeavingDeps,
): Leaving {
  const { drafts, query } = core;
  const hasDrafts = () => drafts.getSummary().changes > 0;

  const holdLeave = (leave: () => void) => {
    text.end();
    if (!hasDrafts()) {
      return false;
    }
    core.patch({ prompt: { leave } });
    return true;
  };

  const discard = () => {
    const changes = drafts.getSummary().changes;
    if (changes === 0 || !saving.dropDrafts()) {
      return;
    }
    const { format } = core.settings().text;
    core.announce(format("edit-discarded", { count: changes }));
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
      await answerLeavePrompt(answer, held, {
        hasDrafts,
        dropDrafts: saving.dropDrafts,
        save: () => saving.save(true),
      });
    },
    listen: () => {
      const stopQuery = watchQuery();
      const stopPage = listenPageLeave({ isDirty: hasDrafts, holdLeave });
      return () => {
        stopQuery();
        stopPage();
      };
    },
  };
}
