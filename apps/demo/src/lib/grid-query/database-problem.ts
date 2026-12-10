import { SourceError } from "@kikstart/filter-grid";

export const QUERY_CANCELED = "57014";
export const FOREIGN_KEY_VIOLATION = "23503";

// Postgres cancels with one code whether the request was dropped or the statement timeout fired; only a dropped request has an aborted signal.
export function toDatabaseProblem(
  error: unknown,
  aborted: boolean,
): SourceError | null {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === QUERY_CANCELED && !aborted) {
    return new SourceError("query_timeout");
  }
  return code === FOREIGN_KEY_VIOLATION
    ? new SourceError("not_an_option")
    : null;
}
