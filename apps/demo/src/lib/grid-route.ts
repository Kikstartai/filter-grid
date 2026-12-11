import "server-only";

import { SourceError, toProblem, type Problem } from "@kikstart/filter-grid";

import { toGridError } from "@/lib/database-problem";

const SERVER_FAULTS: Record<string, number> = {
  request_failed: 500,
  internal: 500,
  query_timeout: 504,
};

export function toGridProblem(error: unknown, aborted = false): Problem {
  const known = toGridError(error, aborted);
  return known instanceof SourceError
    ? toProblem(known)
    : { code: "request_failed", params: {} };
}

export function toProblemResponse(error: unknown, aborted = false): Response {
  const problem = toGridProblem(error, aborted);
  return Response.json(problem, {
    status: SERVER_FAULTS[problem.code] ?? 400,
  });
}
