export type ProblemParams = Record<string, string | number>;

export interface Problem {
  code: string;
  params: ProblemParams;
}

export function describeProblem(code: string, params: ProblemParams): string {
  return [
    code,
    ...Object.entries(params).map(([name, value]) => `${name}=${value}`),
  ].join(" ");
}

export class SourceError extends Error implements Problem {
  readonly code: string;
  readonly params: ProblemParams;

  constructor(code: string, params: ProblemParams = {}) {
    super(describeProblem(code, params));
    this.code = code;
    this.params = params;
  }
}

function isParams(value: unknown): value is ProblemParams {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every(
      (item) => typeof item === "string" || typeof item === "number",
    )
  );
}

// A returned refusal is an object with a string code and an object of params, extra keys allowed, so a server's error body passes through as it came; a list never is one.
export function isProblem(value: unknown): value is Problem {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const { code, params } = value as Partial<Problem>;
  return typeof code === "string" && code.length > 0 && isParams(params);
}

export function toProblem(error: unknown): Problem {
  if (error instanceof SourceError) {
    return { code: error.code, params: error.params };
  }
  if (typeof error === "object" && error !== null) {
    const { code, params } = error as Partial<Problem>;
    if (typeof code === "string" && code.length > 0) {
      return { code, params: isParams(params) ? params : {} };
    }
  }
  return { code: "request_failed", params: {} };
}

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
