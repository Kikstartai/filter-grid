import { readFileSync } from "node:fs";

import { expect, test } from "bun:test";

import {
  ORDERS_EDIT_MIGRATION,
  ORDERS_MOVE_MIGRATION,
  printOrdersEditMigration,
  printOrdersMoveMigration,
} from "./orders-write-functions";

test("the committed move function is the one the SQL package prints from the orders def", () => {
  expect(readFileSync(ORDERS_MOVE_MIGRATION, "utf8")).toBe(
    printOrdersMoveMigration(),
  );
});

test("the committed edit function is the one the SQL package prints from the orders def", () => {
  expect(readFileSync(ORDERS_EDIT_MIGRATION, "utf8")).toBe(
    printOrdersEditMigration(),
  );
});
