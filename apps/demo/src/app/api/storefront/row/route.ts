import { drizzleRow } from "@kikstart/filter-grid-drizzle/pg";

import { getReaderDb } from "@/lib/db/drizzle";
import { catalogProducts } from "@/lib/db/schema";
import { toProblemResponse } from "@/lib/grid-route";
import { STOREFRONT_GRID_DEF } from "@/core/storefront/storefront-grid-def";

export async function GET(request: Request): Promise<Response> {
  try {
    const key = new URL(request.url).searchParams.get("key") ?? "";
    const result = await drizzleRow(
      getReaderDb(),
      catalogProducts,
      STOREFRONT_GRID_DEF,
      key,
    );
    return Response.json(result);
  } catch (error) {
    return toProblemResponse(error, request.signal.aborted);
  }
}
