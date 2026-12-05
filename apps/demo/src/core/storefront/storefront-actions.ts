"use server";

import type { FacetCount, PageResult, Problem } from "@kikstart/filter-grid";

import {
  listStorefrontFacetCounts,
  readStorefrontRows,
} from "./storefront-server";

export async function readStorefrontPageAction(
  queryString: string,
): Promise<PageResult | Problem> {
  return readStorefrontRows(queryString);
}

export async function listStorefrontFacetsAction(
  queryString: string,
): Promise<FacetCount[] | Problem> {
  return listStorefrontFacetCounts(queryString);
}
