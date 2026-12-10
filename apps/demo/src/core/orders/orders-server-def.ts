import type { GridPagination } from "@/lib/grid-query";
import type { SqlGridDef } from "@/lib/grid-sql";

import { ORDERS_GRID_DEF, ORDERS_TRANSITIONS } from "./orders-grid-def";

export const ORDERS_SERVER_DEF: SqlGridDef = {
  ...ORDERS_GRID_DEF,
  relation: "orders",
};

export const ORDERS_SERVER_PAGINATION: GridPagination = {
  grid: ORDERS_GRID_DEF,
  relation: ORDERS_SERVER_DEF.relation,
  transitions: ORDERS_TRANSITIONS,
};
