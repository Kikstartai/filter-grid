import { printMoveFunctionSql } from "@kikstart/filter-grid-sql";

import {
  ORDERS_MOVE_FUNCTION,
  ORDERS_RELATION,
  ORDERS_TRANSITIONS,
} from "./orders-grid-def";
import { ORDERS_SERVER_DEF } from "./orders-server-def";

export const ORDERS_MOVE_MIGRATION = new URL(
  "../../../db/migrations/0012_move_orders.sql",
  import.meta.url,
);

export function printOrdersMoveMigration(): string {
  return `-- Generated from ORDERS_SERVER_DEF by printMoveFunctionSql (bun run db:move-function): change the def or the SQL package and regenerate, never this file.
${printMoveFunctionSql(ORDERS_SERVER_DEF, {
  name: ORDERS_MOVE_FUNCTION,
  returns: ORDERS_RELATION,
  schema: "public",
  transitions: ORDERS_TRANSITIONS,
  roles: ["anonymous"],
})}`;
}
