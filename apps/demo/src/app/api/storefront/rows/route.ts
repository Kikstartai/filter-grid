import { readRowsRequestFromUrl } from "@kikstart/filter-grid";
import { sqlRows } from "@/lib/grid-sql";
import { answerGridRead } from "@/lib/grid-route";
import { executeReaderSql } from "@/lib/pg-executor";
import { STOREFRONT_GRID_DEF } from "@/core/storefront/storefront-grid-def";
import { toStorefrontPage } from "@/core/storefront/storefront-server";

export async function GET(request: Request): Promise<Response> {
  return answerGridRead(request, async (params, signal) =>
    toStorefrontPage(
      await sqlRows(
        executeReaderSql,
        "catalog_products",
        STOREFRONT_GRID_DEF,
        readRowsRequestFromUrl(STOREFRONT_GRID_DEF, params),
        signal,
      ),
    ),
  );
}
