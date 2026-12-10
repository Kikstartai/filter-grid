import { sqlPaginate } from "@/lib/grid-sql";
import { answerGridRead } from "@/lib/grid-route";
import { executeReaderSql } from "@/lib/pg-executor";
import { STOREFRONT_PAGINATION } from "@/core/storefront/storefront-grid-def";
import {
  readStorefrontRequest,
  toStorefrontPage,
} from "@/core/storefront/storefront-server";

export async function GET(request: Request): Promise<Response> {
  return answerGridRead(request, async (params, signal) =>
    toStorefrontPage(
      await sqlPaginate(
        executeReaderSql,
        STOREFRONT_PAGINATION,
        readStorefrontRequest(params),
        signal,
      ),
    ),
  );
}
