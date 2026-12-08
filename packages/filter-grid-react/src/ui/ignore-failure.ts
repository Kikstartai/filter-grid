// A store that cannot load keeps what it shows, and the next action loads it again.
export function ignoreFailure(): void {
  return;
}
