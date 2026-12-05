"use server";

import type {
  FacetCount,
  PageQuery,
  PageResult,
  Problem,
  QueryState,
} from "@kikstart/filter-grid";

import {
  listStorefrontFacetCounts,
  listStorefrontRows,
} from "./storefront-server";

export async function listStorefrontPage(
  query: PageQuery,
): Promise<PageResult | Problem> {
  return listStorefrontRows(query);
}

export async function listStorefrontFacets(
  query: QueryState,
): Promise<FacetCount[] | Problem> {
  return listStorefrontFacetCounts(query);
}
