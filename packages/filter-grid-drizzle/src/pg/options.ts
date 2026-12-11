import {
  normalizeOptionRequest,
  selectOptions,
  type BaseGridDef,
  type FieldOption,
  type OptionSearch,
} from "@kikstart/filter-grid";
import { and, asc, sql, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";

import { requireColumn } from "./columns.ts";
import { buildFilter } from "./filters.ts";
import type { GridDatabase } from "./paginate.ts";

// A lookup is a table or view with a value and a label column; a field with none reads its options off the grid's own table.
export type OptionLookups = Record<string, PgTable>;

// A label is compared in code-point order, the order core compares text in, since a lookup's label is often built and carries no column collation.
function inTextOrder(label: SQL): SQL {
  return sql`${label} collate "pg_c_utf8"`;
}

export async function drizzleOptions(
  db: GridDatabase,
  table: PgTable,
  def: BaseGridDef,
  field: string,
  search: OptionSearch,
  lookups: OptionLookups = {},
): Promise<FieldOption[]> {
  const asked = normalizeOptionRequest(def, field, search);
  if (asked.fixed) {
    return selectOptions(asked, asked.fixed);
  }
  const lookup = Object.hasOwn(lookups, field) ? lookups[field] : null;
  const value = requireColumn(lookup ?? table, lookup ? "value" : field);
  const label = requireColumn(
    lookup ?? table,
    lookup ? "label" : asked.labelField,
  );
  const least = inTextOrder(sql`min(${inTextOrder(sql`${label}::text`)})`);
  const rows = await db
    .select({
      value: sql<string>`${value}::text`,
      label: sql<string>`${least}`,
    })
    .from(lookup ?? table)
    .where(
      and(
        ...asked.filters.map((filter) =>
          filter.field === "value"
            ? buildFilter(value, asked.valueDef, filter)
            : buildFilter(label, asked.labelDef, filter),
        ),
      ),
    )
    .groupBy(value)
    .orderBy(asc(least), asc(inTextOrder(sql`${value}::text`)))
    .limit(asked.limit);
  return rows.map((row) => ({
    value: String(row.value),
    label: String(row.label),
  }));
}
