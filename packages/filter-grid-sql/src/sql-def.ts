import type { BaseGridDef } from "@kikstart/filter-grid";

export interface SqlGridDef extends BaseGridDef {
  relation: string;
}
