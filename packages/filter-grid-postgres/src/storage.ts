import {
  resolveLimits,
  type IndexedGridDef,
  type Limits,
} from "@kikstart/filter-grid";

export interface PostgresGridDef extends IndexedGridDef, Partial<Limits> {
  table: string;
}

export function resolveDefLimits(def: PostgresGridDef): Limits {
  return resolveLimits(def);
}
