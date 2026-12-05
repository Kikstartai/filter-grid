import { SourceError, toProblem, type Problem } from "@kikstart/filter-grid";

import {
  decodeStorefrontQuery,
  listStorefrontFacets,
  readStorefrontPage,
  validateStorefrontQuery,
} from "@/core/storefront/storefront-server";

const READS = {
  rows: readStorefrontPage,
  facets: listStorefrontFacets,
};

function isStorefrontRead(read: string): read is keyof typeof READS {
  return Object.hasOwn(READS, read);
}

const REQUEST_FAILED: Problem = { code: "request_failed", params: {} };

const SERVER_FAULTS: Record<string, number> = {
  request_failed: 500,
  query_timeout: 504,
};

function answerProblem(problem: Problem, status: number): Response {
  return Response.json(problem, { status });
}

export async function GET(
  request: Request,
  { params }: RouteContext<"/api/storefront/[read]">,
): Promise<Response> {
  const { read } = await params;
  if (!isStorefrontRead(read)) {
    return answerProblem({ code: "unsupported", params: {} }, 404);
  }
  const query = decodeStorefrontQuery(new URL(request.url).searchParams);
  const problem = validateStorefrontQuery(query);
  if (problem) {
    return answerProblem(problem, 400);
  }
  try {
    return Response.json(await READS[read](query, request.signal));
  } catch (error) {
    const problem =
      error instanceof SourceError ? toProblem(error) : REQUEST_FAILED;
    return answerProblem(problem, SERVER_FAULTS[problem.code] ?? 422);
  }
}
