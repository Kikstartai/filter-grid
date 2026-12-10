import {
  createGridSource,
  type BaseGridDef,
  type DataSource,
  type GridRow,
} from "@kikstart/filter-grid";
import {
  createMemorySource,
  type MemorySourceOptions,
} from "@kikstart/filter-grid/memory";

interface MemoryDataSourceOptions extends MemorySourceOptions {
  timeZone?: string;
}

export function createMemoryDataSource(
  def: BaseGridDef,
  rows: GridRow[],
  { timeZone, ...options }: MemoryDataSourceOptions = {},
): DataSource {
  return createGridSource(def, createMemorySource(def, rows, options), {
    holdsAllRows: true,
    timeZone,
  });
}
