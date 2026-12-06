import {
  printEditFunctionSql,
  printMoveFunctionSql,
} from "@kikstart/filter-grid-sql";

import {
  ORDERS_EDIT_FUNCTION,
  ORDERS_EDITABLE_FIELDS,
  ORDERS_MOVE_FUNCTION,
  ORDERS_RELATION,
  ORDERS_TRANSITIONS,
} from "./orders-grid-def";
import { ORDERS_SERVER_DEF } from "./orders-server-def";

const HEADER =
  "-- Generated from ORDERS_SERVER_DEF by the SQL package (bun run db:write-functions): change the def or the SQL package and regenerate, never this file.";

export const ORDERS_MOVE_MIGRATION = new URL(
  "../../../db/migrations/0012_move_orders.sql",
  import.meta.url,
);

export const ORDERS_EDIT_MIGRATION = new URL(
  "../../../db/migrations/0013_edit_orders.sql",
  import.meta.url,
);

export function printOrdersMoveMigration(): string {
  return `${HEADER}
${printMoveFunctionSql(ORDERS_SERVER_DEF, {
  name: ORDERS_MOVE_FUNCTION,
  returns: ORDERS_RELATION,
  schema: "public",
  transitions: ORDERS_TRANSITIONS,
  roles: ["anonymous"],
})}`;
}

export function printOrdersEditMigration(): string {
  return `${HEADER}
${printEditFunctionSql(ORDERS_SERVER_DEF, {
  name: ORDERS_EDIT_FUNCTION,
  returns: ORDERS_RELATION,
  schema: "public",
  transitions: ORDERS_TRANSITIONS,
  roles: [],
  fields: ORDERS_EDITABLE_FIELDS,
})}`;
}
