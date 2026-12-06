import type { BaseGridDef } from "@kikstart/filter-grid";

export interface SqlLimits {
  editLimit: number;
  statementTimeoutMs: number;
}

export interface SqlGridDef extends BaseGridDef, Partial<SqlLimits> {
  relation: string;
}

export const DEFAULT_SQL_LIMITS: SqlLimits = {
  editLimit: 500,
  statementTimeoutMs: 5000,
};

export function resolveSqlLimits(def: SqlGridDef): SqlLimits {
  return {
    editLimit: def.editLimit ?? DEFAULT_SQL_LIMITS.editLimit,
    statementTimeoutMs:
      def.statementTimeoutMs ?? DEFAULT_SQL_LIMITS.statementTimeoutMs,
  };
}
