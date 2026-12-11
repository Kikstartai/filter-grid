import { SourceError } from "@kikstart/filter-grid";

export const QUERY_CANCELED = "57014";
export const FOREIGN_KEY_VIOLATION = "23503";
const RAISED = "P0001";

function readParams(detail: unknown): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(String(detail));
    return parsed !== null && typeof parsed === "object"
      ? (parsed as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}

// A write function raises a refusal as its code with the params as JSON in the detail; Postgres cancels with one code whether the request was dropped or the statement timeout fired, and only a dropped request has an aborted signal.
export function toDatabaseProblem(
  error: unknown,
  aborted: boolean,
): SourceError | null {
  const { code, message, detail } = (error ?? {}) as {
    code?: unknown;
    message?: unknown;
    detail?: unknown;
  };
  if (code === RAISED && typeof message === "string") {
    return new SourceError(message, readParams(detail));
  }
  if (code === QUERY_CANCELED && !aborted) {
    return new SourceError("query_timeout");
  }
  return code === FOREIGN_KEY_VIOLATION
    ? new SourceError("not_an_option")
    : null;
}

// A Drizzle query error carries the database's own error as its cause.
export function toGridError(error: unknown, aborted = false): unknown {
  if (error instanceof SourceError) {
    return error;
  }
  return (
    toDatabaseProblem((error as Error | null)?.cause ?? error, aborted) ?? error
  );
}
