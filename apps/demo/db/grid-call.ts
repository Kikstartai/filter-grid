import {
  decodeQuery,
  toLiteralQuery,
  toProblem,
  type BaseGridDef,
  type Problem,
} from "@kikstart/filter-grid";
import {
  drizzlePaginate,
  type GridDatabase,
} from "@kikstart/filter-grid-drizzle/pg";
import type { PgTable } from "drizzle-orm/pg-core";

export type GridCall = { ok: true; value: unknown } | ({ ok: false } & Problem);

export async function callGrid(
  db: GridDatabase,
  table: PgTable,
  def: BaseGridDef,
  path: string,
  timeZone?: string,
): Promise<GridCall> {
  const [name, search = ""] = path.split("?");
  const params = new URLSearchParams(search);
  const decoded = decodeQuery(def, params);
  const query = timeZone
    ? toLiteralQuery(def, decoded, new Date(), timeZone)
    : decoded;
  const calls: Record<string, () => Promise<unknown>> = {
    "": () =>
      drizzlePaginate(db, table, def, {
        ...query,
        limit: Number(params.get("limit") ?? 50),
      }),
    "/count": async () =>
      (
        await drizzlePaginate(db, table, def, {
          ...query,
          limit: 0,
          includeCount: true,
        })
      ).count,
    "/groups": () => drizzlePaginate(db, table, def, { ...query, limit: 0 }),
  };
  const run = calls[name];
  if (!run) {
    throw new Error(`no grid function at ${name}`);
  }
  try {
    return { ok: true, value: await run() };
  } catch (error) {
    return { ok: false, ...toProblem(error) };
  }
}
