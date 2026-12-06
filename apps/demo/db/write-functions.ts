import { writeFileSync } from "node:fs";

import {
  ORDERS_EDIT_MIGRATION,
  ORDERS_MOVE_MIGRATION,
  printOrdersEditMigration,
  printOrdersMoveMigration,
} from "../src/core/orders/orders-write-functions";

writeFileSync(ORDERS_MOVE_MIGRATION, printOrdersMoveMigration());
writeFileSync(ORDERS_EDIT_MIGRATION, printOrdersEditMigration());
