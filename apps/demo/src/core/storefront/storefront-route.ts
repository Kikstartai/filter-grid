import "server-only";

import { SourceError, toProblem, type Problem } from "@kikstart/filter-grid";

type StorefrontRead = (
  params: URLSearchParams,
  signal: AbortSignal,
) => Promise<unknown>;

const SERVER_FAULTS: Record<string, number> = {
  request_failed: 500,
  internal: 500,
  query_timeout: 504,
};

function toStorefrontProblem(error: unknown): Problem {
  return error instanceof SourceError
    ? toProblem(error)
    : { code: "request_failed", params: {} };
}

export async function answerStorefrontRead(
  request: Request,
  read: StorefrontRead,
): Promise<Response> {
  try {
    return Response.json(
      await read(new URL(request.url).searchParams, request.signal),
    );
  } catch (error) {
    const problem = toStorefrontProblem(error);
    return Response.json(problem, {
      status: SERVER_FAULTS[problem.code] ?? 400,
    });
  }
}
