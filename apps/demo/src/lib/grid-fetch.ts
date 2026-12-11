import type { Problem } from "@kikstart/filter-grid";

// A grid's GET route answers JSON, its refusal included; anything else is a failed request.
export async function fetchGridRead<T>(
  path: string,
  params: URLSearchParams,
  signal: AbortSignal,
): Promise<T | Problem> {
  const response = await fetch(`${path}?${params}`, { signal });
  if (!response.headers.get("content-type")?.includes("application/json")) {
    return { code: "request_failed", params: {} };
  }
  return (await response.json()) as T | Problem;
}
