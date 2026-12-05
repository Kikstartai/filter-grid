export type ModifierKeys = Pick<
  KeyboardEvent,
  "shiftKey" | "ctrlKey" | "metaKey" | "altKey"
>;

export function isPlainKey(event: ModifierKeys): boolean {
  return !event.ctrlKey && !event.metaKey && !event.altKey;
}

export function isUnmodified(event: ModifierKeys): boolean {
  return !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey;
}

export function isPlainClick(
  event: ModifierKeys & Pick<MouseEvent, "button">,
): boolean {
  return event.button === 0 && isUnmodified(event);
}
