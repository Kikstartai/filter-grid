import { sqlRow } from "@/lib/grid-sql";
import { answerGridRead } from "@/lib/grid-route";
import { executeReaderSql } from "@/lib/pg-executor";
import { STOREFRONT_GRID_DEF } from "@/core/storefront/storefront-grid-def";
import { toStorefrontRow } from "@/core/storefront/storefront-server";

export async function GET(request: Request): Promise<Response> {
  return answerGridRead(request, async (params, signal) =>
    toStorefrontRow(
      await sqlRow(
        executeReaderSql,
        "catalog_products",
        STOREFRONT_GRID_DEF,
        params.get("key") ?? "",
        signal,
      ),
    ),
  );
}
