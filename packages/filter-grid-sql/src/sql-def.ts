import type { BaseGridDef } from "@kikstart/filter-grid";

export interface SqlLimits {
  pageLimit: number;
  countCap: number;
  exportLimit: number;
  editLimit: number;
  statementTimeoutMs: number;
}

export interface SqlGridDef extends BaseGridDef, Partial<SqlLimits> {
  relation: string;
}

export const PAGE_LIMIT_MAX = 1000;

export const DEFAULT_SQL_LIMITS: SqlLimits = {
  pageLimit: 200,
  countCap: 10_000,
  exportLimit: 50_000,
  editLimit: 500,
  statementTimeoutMs: 5000,
};

export function resolveSqlLimits(def: SqlGridDef): SqlLimits {
  return {
    pageLimit: Math.min(
      def.pageLimit ?? DEFAULT_SQL_LIMITS.pageLimit,
      PAGE_LIMIT_MAX,
    ),
    countCap: def.countCap ?? DEFAULT_SQL_LIMITS.countCap,
    exportLimit: def.exportLimit ?? DEFAULT_SQL_LIMITS.exportLimit,
    editLimit: def.editLimit ?? DEFAULT_SQL_LIMITS.editLimit,
    statementTimeoutMs:
      def.statementTimeoutMs ?? DEFAULT_SQL_LIMITS.statementTimeoutMs,
  };
}
