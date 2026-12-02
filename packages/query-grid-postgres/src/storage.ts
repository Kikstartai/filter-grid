import {
  resolveLimits,
  type IndexedGridDef,
  type Limits,
} from "@kikstart/query-grid";

export interface PostgresGridDef extends IndexedGridDef, Partial<Limits> {
  table: string;
}

export function resolveDefLimits(def: PostgresGridDef): Limits {
  return resolveLimits(def);
}
