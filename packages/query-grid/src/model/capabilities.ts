import { getField, type BaseFieldDef, type BaseGridDef } from "./grid-def.ts";
import type { FilterOp } from "./operators.ts";
import type { QueryState } from "./query-state.ts";

export interface DataSourceCapabilities {
  holdsAllRows: boolean;
  allowsAllOperations: boolean;
  combineOr: boolean;
  canRun: (query: QueryState) => boolean;
  filterOps: Record<string, FilterOp[]>;
  groupFields: string[];
  sortFields: string[];
  thenByFields: string[];
  sortOrders: string[][];
  searchFields: string[];
}

export function listAllowedOps(
  capabilities: DataSourceCapabilities,
  key: string,
): FilterOp[] {
  return Object.hasOwn(capabilities.filterOps, key)
    ? capabilities.filterOps[key]
    : [];
}

export function listFilterFields<F extends BaseFieldDef>(
  def: BaseGridDef<F>,
  capabilities: DataSourceCapabilities,
  keys?: string[],
): F[] {
  const fields = keys
    ? keys.flatMap((key) => getField(def, key) ?? [])
    : def.fields;
  return fields.filter(
    (field) => listAllowedOps(capabilities, field.key).length > 0,
  );
}
