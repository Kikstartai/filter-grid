import type { IndexDef, ServerGridDef } from "@/server/grid/server-def";

import { ORDERS_GRID_DEF } from "./orders-grid-def";

// The demo's own declaration of the indexes 0003_orders_indexes.sql builds: its route refuses a filter or a sort on a field none of them names.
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

export const ORDERS_SERVER_DEF: ServerGridDef = {
  ...ORDERS_GRID_DEF,
  table: "orders",
  indexes: ORDER_INDEXES,
  statementTimeoutMs: 5000,
};
