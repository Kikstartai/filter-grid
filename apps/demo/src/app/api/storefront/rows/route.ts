import {
  listGridCapabilities,
  searchParamsToRowsQuery,
  SourceError,
  validateUserQuery,
} from "@kikstart/filter-grid";
import { drizzlePaginate } from "@kikstart/filter-grid-drizzle/pg";

import { getReaderDb } from "@/lib/db/drizzle";
import { catalogProducts } from "@/lib/db/schema";
import { toProblemResponse } from "@/lib/grid-route";
import {
  STOREFRONT_GRID_DEF,
  STOREFRONT_PAGE_SIZE,
} from "@/core/storefront/storefront-grid-def";

const STOREFRONT_CAPABILITIES = listGridCapabilities(STOREFRONT_GRID_DEF);

// The storefront takes only what its own controls could build, and pages by its own size, whatever the query asks.
export async function GET(request: Request): Promise<Response> {
  try {
    const params = new URL(request.url).searchParams;
    const asked = searchParamsToRowsQuery(STOREFRONT_GRID_DEF, params);
    const problem = validateUserQuery(
      STOREFRONT_GRID_DEF,
      STOREFRONT_CAPABILITIES,
      asked,
    );
    if (problem) {
      throw new SourceError(problem.code, problem.params);
    }
    const query = { ...asked, limit: STOREFRONT_PAGE_SIZE };
    const result = await drizzlePaginate(
      getReaderDb(),
      catalogProducts,
      STOREFRONT_GRID_DEF,
      query,
    );
    return Response.json(result);
  } catch (error) {
    return toProblemResponse(error, request.signal.aborted);
  }
}
