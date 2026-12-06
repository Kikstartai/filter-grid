import { writeFileSync } from "node:fs";

import {
  ORDERS_MOVE_MIGRATION,
  printOrdersMoveMigration,
} from "../src/core/orders/orders-move-function";

writeFileSync(ORDERS_MOVE_MIGRATION, printOrdersMoveMigration());
