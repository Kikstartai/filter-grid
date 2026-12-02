import {
  resolveLimits,
  type IndexedGridDef,
  type Limits,
} from "@kikstart/query-grid";

export interface PostgresGridDef extends IndexedGridDef, Partial<Limits> {
  table: string;
}

export function resolveGridLimits(def: PostgresGridDef): Limits {
  return resolveLimits({
    pageLimit: def.pageLimit,
    countCap: def.countCap,
    exportLimit: def.exportLimit,
    editLimit: def.editLimit,
  });
}
