import {
  decodeQuery,
  toLiteralQuery,
  toProblem,
  type Problem,
} from "@kikstart/filter-grid";
import {
  createSqlSource,
  type SqlExecutor,
  type SqlGridDef,
} from "@kikstart/filter-grid-sql";

export type GridCall = { ok: true; value: unknown } | ({ ok: false } & Problem);

// A path names one grid function and its query as the URL would carry it, so a test reads like the request the browser would make.
export async function callGrid(
  def: SqlGridDef,
  execute: SqlExecutor,
  path: string,
  timeZone?: string,
): Promise<GridCall> {
  const [name, search = ""] = path.split("?");
  const params = new URLSearchParams(search);
  const decoded = decodeQuery(def, params);
  const query = timeZone
    ? toLiteralQuery(def, decoded, new Date(), timeZone)
    : decoded;
  const functions = createSqlSource(def, execute);
  const signal = new AbortController().signal;
  const calls: Record<string, () => Promise<unknown> | unknown> = {
    "": () =>
      functions.rows(
        { ...query, limit: Number(params.get("limit") ?? 50) },
        signal,
      ),
    "/count": () =>
      functions.count?.(
        { ...query, exact: params.get("exact") === "1" },
        signal,
      ),
    "/facets": () => functions.facets?.(query, signal),
    "/groups": () => functions.groups?.(query, signal),
    "/export": () =>
      functions.export?.(
        { ...query, columns: params.get("columns")?.split(",") ?? null },
        signal,
      ),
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
