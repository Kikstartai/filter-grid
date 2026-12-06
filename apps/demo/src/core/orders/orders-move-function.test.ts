import { readFileSync } from "node:fs";

import { expect, test } from "bun:test";

import {
  ORDERS_MOVE_MIGRATION,
  printOrdersMoveMigration,
} from "./orders-move-function";

test("the committed move function is the one the SQL package prints from the orders def", () => {
  expect(readFileSync(ORDERS_MOVE_MIGRATION, "utf8")).toBe(
    printOrdersMoveMigration(),
  );
});
