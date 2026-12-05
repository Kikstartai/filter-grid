import { toProblem, type Problem } from "@kikstart/filter-grid";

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
    return Response.json(await READS[read](query));
  } catch (error) {
    return answerProblem(toProblem(error), 422);
  }
}
