import {
  decodeQuery,
  toLiteralQuery,
  toProblem,
  type Problem,
} from "@kikstart/filter-grid";
import {
  sqlRows,
  type SqlExecutor,
  type SqlGridDef,
} from "../src/lib/grid-sql";

export type GridCall = { ok: true; value: unknown } | ({ ok: false } & Problem);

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
  const signal = new AbortController().signal;
  const calls: Record<string, () => Promise<unknown> | unknown> = {
    "": () =>
      sqlRows(
        execute,
        def.relation,
        def,
        { ...query, limit: Number(params.get("limit") ?? 50), want: {} },
        signal,
      ),
    "/count": async () =>
      (
        await sqlRows(
          execute,
          def.relation,
          def,
          { ...query, limit: 0, want: { count: true } },
          signal,
        )
      ).count,
    "/groups": () =>
      sqlRows(
        execute,
        def.relation,
        def,
        { ...query, limit: 0, want: {} },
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
