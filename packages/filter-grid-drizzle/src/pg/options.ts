import {
  normalizeOptionRequest,
  selectOptions,
  type BaseFieldDef,
  type BaseGridDef,
  type FieldOption,
  type Filter,
  type OptionSearch,
} from "@kikstart/filter-grid";
import { and, asc, ilike, sql, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable, PgView } from "drizzle-orm/pg-core";

import { requireColumn } from "./columns.ts";
import { buildFilter, likePattern } from "./filters.ts";
import type { PgDb } from "./paginate.ts";

// A lookup is a table or view with a value and a label column; a field with none reads its options off the grid's own table.
export type OptionLookups = Record<string, PgTable | PgView>;

// A label is compared in code-point order, the order core compares text in, since a lookup's label is often built and carries no column collation.
function inTextOrder(label: SQL): SQL {
  return sql`${label} collate "pg_c_utf8"`;
}

export async function drizzleOptions(
  db: PgDb,
  table: PgTable | PgView,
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
            : buildLabelFilter(label, asked.labelDef, filter),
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

// A label the application leaves on the value column may be a number or a uuid, so the typed text is matched against its text, as the memory source does.
function buildLabelFilter(
  label: PgColumn,
  labelDef: BaseFieldDef,
  filter: Filter,
): SQL {
  return filter.op === "contains"
    ? ilike(sql`${label}::text`, likePattern(filter.value, true, true))
    : buildFilter(label, labelDef, filter);
}
