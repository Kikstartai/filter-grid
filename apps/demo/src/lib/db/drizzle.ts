import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";

import { createDemoPool, DEMO_STATEMENT_TIMEOUT_MS } from "./pool";

export type GridDb = NodePgDatabase;

let reader: GridDb | null = null;
let writer: GridDb | null = null;

// The grids read as grid_reader, a role that may read the grids' tables and write nothing, under the demo's statement timeout; the pool opens on first use, so a build that imports a route opens no connection.
export function getReaderDb(): GridDb {
  reader ??= drizzle({
    client: createDemoPool(
      process.env.FILTER_GRID_DATABASE_URL,
      DEMO_STATEMENT_TIMEOUT_MS,
      "grid_reader",
    ),
  });
  return reader;
}

// Moves and edits run as grid_writer, a role that may only call the orders' move and edit functions, which check and write each list as their owner.
export function getWriterDb(): GridDb {
  writer ??= drizzle({
    client: createDemoPool(
      process.env.FILTER_GRID_DATABASE_URL,
      DEMO_STATEMENT_TIMEOUT_MS,
      "grid_writer",
    ),
  });
  return writer;
}
