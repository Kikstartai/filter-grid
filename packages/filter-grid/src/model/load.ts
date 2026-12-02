import type { QueryState } from "./query-state.ts";

export type LoadStatus = "idle" | "loading" | "error";

export function isAbort(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: unknown }).name === "AbortError"
  );
}

export function createAbortable(): () => AbortController {
  let current: AbortController | null = null;
  return () => {
    current?.abort();
    current = new AbortController();
    return current;
  };
}

export function sameFilters(a: QueryState, b: QueryState): boolean {
  return (
    a.filters === b.filters && a.combine === b.combine && a.search === b.search
  );
}

export function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
