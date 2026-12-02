import type { CellEdit, Problem } from "@kikstart/filter-grid";

export const SUB_ROUTES = [
  "count",
  "total",
  "facets",
  "options",
  "groups",
  "export",
  "transitions",
  "lane",
  "order",
  "edit",
] as const;

export type SubRoute = (typeof SUB_ROUTES)[number];

export const POST_ROUTES: readonly SubRoute[] = ["lane", "order", "edit"];

export const LIMIT_PARAM = "limit";
export const EXACT_PARAM = "exact";
export const COLUMNS_PARAM = "columns";
export const COLUMNS_SEPARATOR = ",";

export interface ErrorBody extends Problem {
  error: string;
  message: string;
}

export interface MoveBody {
  id: string;
  to: string;
}

export interface ReorderBody {
  id: string;
  after: string | null;
  before: string | null;
  lane?: string;
}

export interface EditBody {
  edits: CellEdit[];
}
