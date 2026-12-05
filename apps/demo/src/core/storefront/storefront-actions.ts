"use server";

import {
  toProblem,
  type FacetCount,
  type PageResult,
  type Problem,
} from "@kikstart/filter-grid";

import { listStorefrontFacets, readStorefrontPage } from "./storefront-server";

export async function readStorefrontPageAction(
  queryString: string,
): Promise<PageResult | Problem> {
  return readStorefrontPage(queryString).catch(toProblem);
}

export async function listStorefrontFacetsAction(
  queryString: string,
): Promise<FacetCount[] | Problem> {
  return listStorefrontFacets(queryString).catch(toProblem);
}
