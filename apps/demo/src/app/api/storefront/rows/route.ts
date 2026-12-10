import { sqlRows } from "@/lib/grid-sql";
import { answerGridRead } from "@/lib/grid-route";
import { executeReaderSql } from "@/lib/pg-executor";
import {
  STOREFRONT_GRID_DEF,
  STOREFRONT_RELATION,
} from "@/core/storefront/storefront-grid-def";
import {
  readStorefrontRequest,
  toStorefrontPage,
} from "@/core/storefront/storefront-server";

export async function GET(request: Request): Promise<Response> {
  return answerGridRead(request, async (params, signal) =>
    toStorefrontPage(
      await sqlRows(
        executeReaderSql,
        STOREFRONT_RELATION,
        STOREFRONT_GRID_DEF,
        readStorefrontRequest(params),
        signal,
      ),
    ),
  );
}
