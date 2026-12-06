import { createGridSource, type DataSource } from "./data-source.ts";
import type { BaseGridDef, GridRow } from "./grid-def.ts";
import {
  createMemorySource,
  type MemorySourceOptions,
} from "./memory-source.ts";

interface MemoryDataSourceOptions extends MemorySourceOptions {
  timeZone?: string;
}

export function createMemoryDataSource(
  def: BaseGridDef,
  rows: GridRow[] | Promise<GridRow[]>,
  { timeZone, ...options }: MemoryDataSourceOptions = {},
): DataSource {
  return createGridSource(def, createMemorySource(def, rows, options), {
    holdsAllRows: true,
    timeZone,
  });
}
