import type { IndexDef, SqlGridDef } from "@kikstart/filter-grid-sql";

import { ORDERS_GRID_DEF } from "./orders-grid-def";

// The demo's own declaration of the indexes 0003_orders_indexes.sql builds: the SQL source refuses a filter or a sort on a field none of them names.
export const ORDER_INDEXES: IndexDef[] = [
  { filter: [], sort: ["created_at"] },
  { filter: [], sort: ["total"] },
  { filter: ["status_code"], sort: ["created_at"] },
  { filter: ["status_code"], sort: ["total"] },
  { filter: ["customer_id"], sort: ["created_at"] },
  { filter: ["region"], sort: ["created_at"] },
  { filter: ["channel"], sort: ["created_at"] },
  { filter: ["assignee"], sort: ["created_at"] },
  { filter: ["status_code", "region"], sort: ["created_at"] },
  { filter: ["status_code", "channel"], sort: ["created_at"] },
  { filter: [], sort: ["item_count", "total"] },
  { text: "customer_name" },
];

export const ORDERS_SERVER_DEF: SqlGridDef = {
  ...ORDERS_GRID_DEF,
  relation: "orders",
  indexes: ORDER_INDEXES,
  statementTimeoutMs: 5000,
};
