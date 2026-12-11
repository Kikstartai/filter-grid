import "server-only";

import { SourceError, toProblem, type Problem } from "@kikstart/filter-grid";

import { toDatabaseProblem } from "@/lib/grid-query";

type GridRead = (
  params: URLSearchParams,
  signal: AbortSignal,
) => Promise<unknown>;

const SERVER_FAULTS: Record<string, number> = {
  request_failed: 500,
  internal: 500,
  query_timeout: 504,
};

// A Drizzle query error carries the database's own error as its cause.
export function answerGridProblem(error: unknown, aborted = false): Response {
  const known =
    error instanceof SourceError
      ? error
      : toDatabaseProblem((error as Error | null)?.cause ?? error, aborted);
  const problem: Problem = known
    ? toProblem(known)
    : { code: "request_failed", params: {} };
  return Response.json(problem, {
    status: SERVER_FAULTS[problem.code] ?? 400,
  });
}

export async function answerGridRead(
  request: Request,
  read: GridRead,
): Promise<Response> {
  try {
    return Response.json(
      await read(new URL(request.url).searchParams, request.signal),
    );
  } catch (error) {
    return answerGridProblem(error, request.signal.aborted);
  }
}
