export { createGridEditParts, type GridEditParts } from "./edit-cells.tsx";
export { EditChrome } from "./edit-chrome.tsx";
export { createEditSession, type EditSession } from "./edit-session.ts";
export { listReadOnlyReasons } from "./edit-text.ts";

import { announce as announceLive } from "@ui-sdk/core";

export function announce(text: string): void {
  announceLive(text);
}
