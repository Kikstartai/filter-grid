import type { SqlGridDef } from "@kikstart/filter-grid-sql";

import { ORDERS_GRID_DEF } from "./orders-grid-def";

export const ORDERS_SERVER_DEF: SqlGridDef = {
  ...ORDERS_GRID_DEF,
  relation: "orders",
  statementTimeoutMs: 5000,
};
