import type { IndexedGridDef } from "@kikstart/query-grid";

export interface PostgresGridDef extends IndexedGridDef {
  table: string;
  aggregateTable?: string;
}
