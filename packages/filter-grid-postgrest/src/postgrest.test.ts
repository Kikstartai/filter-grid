import { describe, expect, test } from "bun:test";

import {
  buildCountQuery,
  buildGroupsQuery,
  buildRowsQuery,
  buildTotalsQuery,
  BLANK_GROUP,
  createGridSource,
  decodeCursor,
  encodeCursor,
  GROUP_LIMIT,
  isProblem,
  SourceError,
  type BaseGridDef,
  type GridRow,
  type LanePage,
  type PageResult,
  type QueryState,
} from "@kikstart/filter-grid";
import {
  CONFORMANCE_DEF,
  toConformanceQuery,
} from "@kikstart/filter-grid/conformance";

import {
  printGroupRead,
  printRowsRead,
  printTotalsRead,
  printWhere,
  quote,
} from "./postgrest.ts";
import {
  createPostgrestSource,
  type PostgrestClient,
  type PostgrestFilterBuilder,
  type PostgrestResponse,
} from "./postgrest-source.ts";

const EDGE_FIELDS = new Set(["ref", "weight"]);
const DEF: BaseGridDef = {
  ...CONFORMANCE_DEF,
  fields: CONFORMANCE_DEF.fields.filter((field) => !EDGE_FIELDS.has(field.key)),
  filters: (CONFORMANCE_DEF.filters ?? []).filter(
    (entry) => typeof entry !== "string" || !EDGE_FIELDS.has(entry),
  ),
  totalFields: ["amount"],
  laneField: undefined,
  reorderField: undefined,
};
const signal = new AbortController().signal;

function query(partial: Partial<QueryState>): QueryState {
  return toConformanceQuery(DEF, partial);
}

function where(def: BaseGridDef, asked: QueryState): string | null {
  return printWhere(def, buildCountQuery(def, asked).where);
}

interface Call {
  relation: string;
  select?: string;
  options?: unknown;
  or?: string;
  order: [string, boolean][];
  limit?: number;
  update?: Record<string, unknown>;
  filters: [string, string, unknown][];
  embedded?: Record<string, { or?: string; order: string[]; limit?: number }>;
}

function embeddedOf(call: Call, table: string) {
  call.embedded ??= {};
  call.embedded[table] ??= { order: [] };
  return call.embedded[table];
}

function createFakeClient(
  answer: (call: Call) => PostgrestResponse<unknown>,
  rpcAnswer: unknown = { saved: true, rows: [] },
  rpcError: PostgrestResponse<unknown>["error"] = null,
) {
  const calls: Call[] = [];
  const rpcs: [string, unknown][] = [];
  const builder = (call: Call): PostgrestFilterBuilder<GridRow[]> => {
    const self: PostgrestFilterBuilder<GridRow[]> = {
      or: (filters, options) => {
        if (options?.referencedTable) {
          embeddedOf(call, options.referencedTable).or = filters;
        } else {
          call.or = filters;
        }
        return self;
      },
      filter: (column, operator, value) => {
        call.filters.push([column, operator, value]);
        return self;
      },
      order: (column, options) => {
        if (options?.referencedTable) {
          embeddedOf(call, options.referencedTable).order.push(
            `${column}.${options.ascending ? "asc" : "desc"}${options.nullsFirst ? ".nullsfirst" : ""}`,
          );
        } else {
          call.order.push([column, options?.ascending ?? true]);
        }
        return self;
      },
      limit: (count, options) => {
        if (options?.referencedTable) {
          embeddedOf(call, options.referencedTable).limit = count;
        } else {
          call.limit = count;
        }
        return self;
      },
      abortSignal: () => self,
      select: (columns) => {
        call.select = columns;
        return self;
      },
      then: (resolve, reject) =>
        Promise.resolve(answer(call) as PostgrestResponse<GridRow[]>).then(
          resolve,
          reject,
        ),
    };
    return self;
  };
  const client: PostgrestClient = {
    from: (relation) => ({
      select: (select, options) => {
        const call: Call = {
          relation,
          select,
          options,
          order: [],
          filters: [],
        };
        calls.push(call);
        return builder(call);
      },
      update: (values) => {
        const call: Call = { relation, update: values, order: [], filters: [] };
        calls.push(call);
        return builder(call);
      },
    }),
    rpc: async (fn, args) => {
      rpcs.push([fn, args]);
      return rpcError
        ? { data: null, error: rpcError }
        : { data: rpcAnswer, error: null };
    },
  };
  return { client, calls, rpcs };
}

describe("the translator", () => {
  test("every value is double-quoted, with quotes and backslashes escaped", () => {
    expect(quote('a,b.(c):"d"\\')).toBe('"a,b.(c):\\"d\\"\\\\"');
  });

  test("a negation keeps blanks only on a nullable field", () => {
    expect(
      where(
        DEF,
        query({ filters: [{ field: "note", op: "neq", value: "x" }] }),
      ),
    ).toBe('or(note.neq."x",note.is.null)');
    expect(
      where(
        DEF,
        query({ filters: [{ field: "name", op: "neq", value: "x" }] }),
      ),
    ).toBe('name.neq."x"');
  });

  test("a between is a condition for each end, and an open end leaves one comparison", () => {
    expect(
      where(
        DEF,
        query({
          filters: [{ field: "qty", op: "between", min: "5", max: "15" }],
        }),
      ),
    ).toBe('and(qty.gte."5",qty.lte."15")');
    expect(
      where(
        DEF,
        query({
          filters: [{ field: "qty", op: "not_between", min: "5", max: null }],
        }),
      ),
    ).toBe('or(qty.lt."5",qty.is.null)');
  });

  test("a pattern escapes the user's wildcards", () => {
    expect(
      where(
        DEF,
        query({ filters: [{ field: "note", op: "contains", value: "50%_" }] }),
      ),
    ).toBe('note.ilike."*50\\\\%\\\\_*"');
  });

  test("a text match holding * is refused, since PostgREST reads it as a wildcard", () => {
    expect(() =>
      where(
        DEF,
        query({ filters: [{ field: "note", op: "contains", value: "a*b" }] }),
      ),
    ).toThrow("unsupported_character character=*");
    expect(() => where(DEF, query({ search: "gi*ft" }))).toThrow(SourceError);
  });

  test("lists, arrays and blanks", () => {
    expect(
      where(
        DEF,
        query({
          filters: [
            { field: "tag", op: "in", values: ["red", null] },
            { field: "labels", op: "all_of", values: ["x", "z"] },
            { field: "labels", op: "blank" },
          ],
        }),
      ),
    ).toBe(
      'and(or(tag.in.("red"),tag.is.null,tag.eq.""),labels.cs.{"x","z"},or(labels.is.null,labels.eq.{}))',
    );
  });

  test("Match any is one or over whole terms, and the search ANDs beside it", () => {
    expect(
      where(
        DEF,
        query({
          combine: "or",
          search: "gift",
          filters: [
            { field: "status", op: "in", values: ["open"] },
            { field: "amount", op: "between", min: "200", max: "250" },
          ],
        }),
      ),
    ).toBe(
      'and(or(status.in.("open"),and(amount.gte."200",amount.lte."250")),or(name.ilike."*gift*",note.ilike."*gift*"))',
    );
  });

  test("a page orders by the sort and the key, blanks last ascending and first descending, and a cursor continues past the last row", () => {
    const first = printRowsRead(
      DEF,
      buildRowsQuery(
        DEF,
        query({ sort: [{ field: "status", direction: "desc" }] }),
        3,
      ),
    );
    expect(first).toEqual({
      select: "id,name,note,status,tag,qty,amount,day,at,labels",
      where: null,
      order: [
        { column: "status", ascending: false, nullsFirst: true },
        { column: "id", ascending: false, nullsFirst: true },
      ],
      limit: 4,
    });
    const next = printRowsRead(
      DEF,
      buildRowsQuery(
        DEF,
        query({
          sort: [{ field: "status", direction: "desc" }],
          cursor: encodeCursor(["paid", "7"]),
        }),
        3,
      ),
    );
    expect(next.where).toBe(
      'or(status.lt."paid",and(status.eq."paid",id.lt."7"))',
    );
    expect(decodeCursor("nope")).toBeNull();
    expect(() =>
      buildRowsQuery(DEF, query({ cursor: encodeCursor(["a", "b", "c"]) }), 3),
    ).toThrow(SourceError);
  });

  test("a page in manual order orders by the reorder field, which is no field of the def", () => {
    const ranked = { ...DEF, reorderField: "rank" };
    const read = printRowsRead(
      ranked,
      buildRowsQuery(
        ranked,
        query({
          sort: [{ field: "rank", direction: "asc" }],
          cursor: encodeCursor(["2.5", "7"]),
        }),
        3,
      ),
    );
    expect(read.order[0]).toEqual({
      column: "rank",
      ascending: true,
      nullsFirst: false,
    });
    expect(read.where).toContain("rank.gt.");
  });

  test("totals and groups read aggregates", () => {
    expect(printTotalsRead(DEF, buildTotalsQuery(DEF, query({}))).select).toBe(
      "count(),amount_sum:amount.sum()",
    );
    expect(
      printGroupRead(
        DEF,
        buildGroupsQuery(DEF, query({ group: ["status", "tag"] })),
      ),
    ).toMatchObject({
      select: "value:status,count(),amount_sum:amount.sum()",
      where: 'and(status.not.is.null,status.neq."")',
      order: [
        { column: "count", ascending: false, nullsFirst: false },
        { column: "status", ascending: true, nullsFirst: false },
      ],
      limit: GROUP_LIMIT + 1,
    });
  });

  test("a query the grid does not allow is refused before any request", () => {
    expect(() =>
      where(DEF, query({ filters: [{ field: "nope", op: "eq", value: "1" }] })),
    ).toThrow(SourceError);
  });
});

describe("the source", () => {
  test("rows read one more than the page and hand back a cursor", async () => {
    const rows = [1, 2, 3, 4].map((id) => ({ id, status: "open" }));
    const { client, calls } = createFakeClient(() => ({
      data: rows,
      error: null,
    }));
    const functions = createPostgrestSource(DEF, client, {
      relation: "conformance_rows",
    });
    const page = (await functions.rows(
      { ...query({}), limit: 3 },
      signal,
    )) as PageResult;
    expect(calls[0]).toMatchObject({
      relation: "conformance_rows",
      limit: 4,
      order: [
        ["id", true],
        ["id", true],
      ],
    });
    expect(page.rows).toHaveLength(3);
    expect(decodeCursor(String(page.nextCursor))).toEqual(["3", "3"]);
  });

  test("a list field's facet adds each list's rows to every value it holds, and a list holding none to the blank bucket", async () => {
    const { client, calls } = createFakeClient(() => ({
      data: [
        { value: ["x", "y"], count: 2 },
        { value: ["y"], count: 1 },
        { value: null, count: 3 },
        { value: [], count: 1 },
      ],
      error: null,
    }));
    const def = { ...DEF, totalFields: undefined };
    const { facets } = createPostgrestSource(def, client, {
      relation: "conformance_rows",
    });
    expect(
      await facets?.({ ...query({}), fields: ["labels"] }, signal),
    ).toEqual([
      { field: "labels", value: BLANK_GROUP, count: 4, sums: {} },
      { field: "labels", value: "y", count: 3, sums: {} },
      { field: "labels", value: "x", count: 2, sums: {} },
    ]);
    expect(calls[0].select).toBe("value:labels,count()");
  });

  test("more filters than the user's cap read, since a scope adds its filters to the user's", async () => {
    const { client, calls } = createFakeClient(() => ({
      data: [],
      error: null,
    }));
    const functions = createPostgrestSource(DEF, client, {
      relation: "conformance_rows",
    });
    const filters = Array.from({ length: 21 }, (_, at) => ({
      field: "qty",
      op: "gte" as const,
      value: String(at),
    }));
    const page = (await functions.rows(
      { ...query({ filters }), limit: 3 },
      signal,
    )) as PageResult;
    expect(page.rows).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  test("every count is exact, clamped to the cap unless exact is asked for", async () => {
    const { client, calls } = createFakeClient(() => ({
      data: null,
      error: null,
      count: 20_000,
    }));
    const { count } = createPostgrestSource(DEF, client, {
      relation: "conformance_rows",
    });
    expect(await count?.({ ...query({}), exact: false }, signal)).toEqual({
      count: 10_000,
      capped: true,
    });
    expect(calls[0].options).toEqual({ count: "exact", head: true });
    expect(calls[0].limit).toBe(0);
    expect(await count?.({ ...query({}), exact: true }, signal)).toEqual({
      count: 20_000,
      capped: false,
    });
    expect(calls[1].options).toEqual({ count: "exact", head: true });
  });

  test("groups are counted, ordered and cut in the database: one read past the limit flags the cut and keeps what it read", async () => {
    const rows = Array.from({ length: GROUP_LIMIT + 1 }, (_, at) => ({
      value: `v${String(at).padStart(3, "0")}`,
      count: GROUP_LIMIT + 1 - at,
      amount_sum: at,
    }));
    const { client, calls } = createFakeClient((call) => ({
      data: call.select?.startsWith("value:") ? rows : [{ count: 0 }],
      error: null,
    }));
    const def = {
      ...DEF,
      fields: DEF.fields.map((field) =>
        field.key === "name" ? { ...field, grouping: true } : field,
      ),
    };
    const functions = createPostgrestSource(def, client, {
      relation: "conformance_rows",
    });
    const result = await functions.groups?.(query({ group: ["name"] }), signal);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({
      select: "value:name,count(),amount_sum:amount.sum()",
      or: 'and(name.not.is.null,name.neq."")',
      order: [
        ["count", false],
        ["name", true],
      ],
      limit: GROUP_LIMIT + 1,
    });
    expect(calls[1]).toMatchObject({
      select: "count(),amount_sum:amount.sum()",
      or: 'or(name.is.null,name.eq."")',
    });
    expect(result).toMatchObject({ truncated: true });
    expect(
      isProblem(result) ? [] : result?.groups.map((group) => group.value),
    ).toEqual(rows.slice(0, GROUP_LIMIT).map((row) => row.value));
  });

  test("with two keys only the first level is read, and null and empty text are one blank bucket ranked among the rest", async () => {
    const { client, calls } = createFakeClient((call) => ({
      data: call.select?.startsWith("value:")
        ? [
            { value: "red", count: 3, amount_sum: 6 },
            { value: "blue", count: 1, amount_sum: 2 },
          ]
        : [{ count: 2, amount_sum: "0.10" }],
      error: null,
    }));
    const functions = createPostgrestSource(DEF, client, {
      relation: "conformance_rows",
    });
    const result = await functions.groups?.(
      query({ group: ["tag", "status"] }),
      signal,
    );
    expect(calls).toHaveLength(2);
    expect(calls.every((call) => !call.select?.includes("status"))).toBe(true);
    expect(result).toEqual({
      truncated: false,
      groups: [
        {
          value: "red",
          label: null,
          count: 3,
          capped: false,
          sums: { amount: 6 },
        },
        {
          value: "_empty",
          label: null,
          count: 2,
          capped: false,
          sums: { amount: 0.1 },
        },
        {
          value: "blue",
          label: null,
          count: 1,
          capped: false,
          sums: { amount: 2 },
        },
      ],
    });
  });

  test("lane counts are one aggregate grouped by the lane, each lane clamped to the cap, every lane answered", async () => {
    const { client, calls } = createFakeClient(() => ({
      data: [
        { lane: "open", count: 12_000 },
        { lane: "paid", count: 3 },
      ],
      error: null,
    }));
    const { laneCounts } = createPostgrestSource(
      { ...DEF, laneField: "status" },
      client,
      { relation: "conformance_rows" },
    );
    expect(
      await laneCounts?.(
        {
          ...query({
            filters: [
              { field: "status", op: "in", values: ["open"] },
              { field: "tag", op: "in", values: ["red"] },
            ],
          }),
          lanes: ["open", "paid", "shipped"],
        },
        signal,
      ),
    ).toEqual([
      { lane: "open", count: 10_000, capped: true },
      { lane: "paid", count: 3, capped: false },
      { lane: "shipped", count: 0, capped: false },
    ]);
    expect(
      calls.map(({ select, or, limit }) => ({ select, or, limit })),
    ).toEqual([
      {
        select: "lane:status,count()",
        or: 'and(tag.in.("red"),status.in.("open","paid","shipped"))',
        limit: undefined,
      },
    ]);
  });

  test("lane rows are one read of the lane relation, each lane embedding its own filtered, ordered page one row past the limit, and light up only with a lane relation", async () => {
    const { client, calls } = createFakeClient(() => ({
      data: [
        { lane: "open", rows: [{ id: 8 }, { id: 5 }] },
        { lane: "paid", rows: [{ id: 2 }] },
      ],
      error: null,
    }));
    const laned = { ...DEF, laneField: "status" };
    const bare = createPostgrestSource(laned, client, {
      relation: "conformance_rows",
    });
    expect(bare.laneRows).toBeUndefined();
    const { laneRows } = createPostgrestSource(laned, client, {
      relation: "conformance_rows",
      lanes: { relation: "statuses", value: "code" },
    });
    const pages = (await laneRows?.(
      {
        ...query({
          filters: [
            { field: "status", op: "in", values: ["open"] },
            { field: "tag", op: "in", values: ["red"] },
          ],
          sort: [{ field: "note", direction: "desc" }],
        }),
        lanes: ["open", "paid", "shipped"],
        limit: 1,
      },
      signal,
    )) as LanePage[];
    expect(pages.map(({ lane, rows }) => [lane, rows])).toEqual([
      ["open", [{ id: 8 }]],
      ["paid", [{ id: 2 }]],
      ["shipped", []],
    ]);
    expect(pages.map((page) => page.nextCursor !== null)).toEqual([
      true,
      false,
      false,
    ]);
    expect(calls).toHaveLength(1);
    expect(calls[0].relation).toBe("statuses");
    expect(calls[0].select).toStartWith("lane:code,rows:conformance_rows(id,");
    expect(calls[0].or).toBe('code.in.("open","paid","shipped")');
    expect(calls[0].embedded).toEqual({
      rows: {
        or: 'and(tag.in.("red"),status.in.("open","paid","shipped"))',
        order: ["note.desc.nullsfirst", "id.desc.nullsfirst"],
        limit: 2,
      },
    });
  });

  test("a facet reads only the named field and merges the null and empty-text buckets into one blank bucket", async () => {
    const { client, calls } = createFakeClient(() => ({
      data: [
        { value: null, count: 1, amount_sum: 1 },
        { value: "red", count: 2, amount_sum: 2 },
        { value: "", count: 2, amount_sum: 3 },
      ],
      error: null,
    }));
    const { facets } = createPostgrestSource(DEF, client, {
      relation: "conformance_rows",
    });
    const counts = await facets?.({ ...query({}), fields: ["tag"] }, signal);
    expect(
      (Array.isArray(counts) ? counts : [])
        .filter((item) => item.field === "tag")
        .map((item) => [item.value, item.count, item.sums]),
    ).toEqual([
      ["_empty", 3, { amount: 4 }],
      ["red", 2, { amount: 2 }],
    ]);
    expect(calls.map((call) => call.select)).toEqual([
      "value:tag,count(),amount_sum:amount.sum()",
    ]);
  });

  test("a statement timeout and a raised code reach the grid as problems", async () => {
    const timeout = createFakeClient(() => ({
      data: null,
      error: { message: "canceling statement", code: "57014" },
    }));
    const source = createPostgrestSource(DEF, timeout.client, {
      relation: "conformance_rows",
    });
    await expect(
      source.rows({ ...query({}), limit: 3 }, signal),
    ).rejects.toMatchObject({ code: "query_timeout", params: {} });
    const raised = createFakeClient(() => ({
      data: null,
      error: {
        message: "transition_refused",
        code: "P0001",
        details: '{"to":"open"}',
      },
    }));
    const refusing = createPostgrestSource(DEF, raised.client, {
      relation: "conformance_rows",
    });
    await expect(
      refusing.rows({ ...query({}), limit: 3 }, signal),
    ).rejects.toMatchObject({
      code: "transition_refused",
      params: { to: "open" },
    });
  });

  test("moves and edits light up only when the application names how they run", async () => {
    const { client, rpcs } = createFakeClient(() => ({
      data: [],
      error: null,
    }));
    const bare = createPostgrestSource(DEF, client, {
      relation: "conformance_rows",
    });
    expect(bare.changeLane).toBeUndefined();
    expect(bare.reorderRow).toBeUndefined();
    expect(bare.saveEdits).toBeUndefined();
    const full = createPostgrestSource(
      { ...DEF, laneField: "status" },
      client,
      {
        relation: "conformance_rows",
        changeLane: { rpc: "move_lane" },
        reorderRow: { rpc: "move_rank" },
        saveEdits: { rpc: "save_edits" },
      },
    );
    await full.changeLane?.([{ id: "1", expected: 1, rank: 1, lane: "paid" }]);
    await full.reorderRow?.([
      { id: "01", expected: 1, rank: 0.5 },
      { id: "2", expected: 2, rank: 2 },
    ]);
    expect(await full.saveEdits?.([])).toEqual({ saved: true, rows: [] });
    await full.saveEdits?.([
      { id: "02", field: "name", value: "a", expected: "b" },
    ]);
    expect(rpcs).toEqual([
      [
        "move_lane",
        { writes: [{ id: "1", expected: 1, rank: 1, lane: "paid" }] },
      ],
      [
        "move_rank",
        {
          writes: [
            { id: "1", expected: 1, rank: 0.5 },
            { id: "2", expected: 2, rank: 2 },
          ],
        },
      ],
      [
        "save_edits",
        { edits: [{ id: "2", field: "name", value: "a", expected: "b" }] },
      ],
    ]);
  });

  test("core reads a move or a save first, so a list it refuses never reaches the function", async () => {
    const { client, rpcs } = createFakeClient(() => ({
      data: [],
      error: null,
    }));
    const source = createPostgrestSource(
      { ...DEF, laneField: "status" },
      client,
      {
        relation: "conformance_rows",
        reorderRow: { rpc: "move_rank" },
        saveEdits: { rpc: "save_edits", editLimit: 1 },
      },
    );
    await expect(source.reorderRow?.([])).rejects.toMatchObject({
      code: "invalid_value",
      params: { field: "writes" },
    });
    await expect(
      source.saveEdits?.([
        { id: "1", field: "name", value: "a", expected: "b" },
        { id: "2", field: "name", value: "a", expected: "b" },
      ]),
    ).rejects.toMatchObject({ code: "too_many_edits", params: { max: 1 } });
    expect(rpcs).toEqual([]);
  });

  test("a move answers the rows the application's function changed", async () => {
    const moved = { id: "1", status: "paid" };
    const { client } = createFakeClient(
      () => ({ data: [], error: null }),
      [moved],
    );
    const { changeLane } = createPostgrestSource(
      { ...DEF, laneField: "status" },
      client,
      { relation: "conformance_rows", changeLane: { rpc: "move_lane" } },
    );
    expect(
      await changeLane?.([{ id: "1", expected: 1, rank: 1, lane: "paid" }]),
    ).toEqual([moved]);
  });

  test("a stale expected rank comes back from the function as move_conflict", async () => {
    const { client, rpcs } = createFakeClient(
      () => ({ data: [], error: null }),
      [],
      { message: "move_conflict", code: "P0001", details: "", hint: "" },
    );
    const source = createPostgrestSource(
      { ...DEF, laneField: "status", reorderField: "amount" },
      client,
      { relation: "conformance_rows", reorderRow: { rpc: "move_rank" } },
    );
    await expect(
      source.reorderRow?.([
        { id: "1", expected: 9, rank: 0.5 },
        { id: "2", expected: 2, rank: 2 },
      ]),
    ).rejects.toMatchObject({ code: "move_conflict", params: {} });
    expect(rpcs).toHaveLength(1);
  });

  test("a day on a datetime reaches PostgREST as the grid zone's instants", async () => {
    const { client, calls } = createFakeClient(() => ({
      data: [],
      error: null,
    }));
    const source = createGridSource(
      DEF,
      createPostgrestSource(DEF, client, { relation: "conformance_rows" }),
      { timeZone: "Africa/Johannesburg" },
    );
    await source.fetchPage(
      query({ filters: [{ field: "at", op: "eq", value: "2026-03-03" }] }),
      3,
      signal,
    );
    expect(calls[0].or).toBe(
      'and(at.gte."2026-03-03T00:00:00+02:00",at.lt."2026-03-04T00:00:00+02:00")',
    );
  });

  test("an export is one count and one read: a capped count refuses it before any row is read", async () => {
    const all = Array.from({ length: 6 }, (_, at) => ({
      id: at + 1,
      name: `n${at}`,
    }));
    const { client, calls } = createFakeClient((call) => ({
      data: all.slice(0, call.limit),
      error: null,
      count: all.length,
    }));
    const source = createPostgrestSource(DEF, client, {
      relation: "conformance_rows",
      exportCeiling: 5,
    });
    await expect(
      source.export?.({ ...query({}), columns: ["name"] }, signal),
    ).rejects.toMatchObject({ code: "export_too_large", params: { limit: 5 } });
    expect(calls).toHaveLength(1);
    expect(calls[0].limit).toBe(0);
    const exact = createPostgrestSource(DEF, client, {
      relation: "conformance_rows",
      exportCeiling: 6,
    });
    const csv = await exact.export?.(
      { ...query({}), columns: ["name"] },
      signal,
    );
    expect(String(csv).trimEnd().split("\r\n")).toHaveLength(7);
    expect(calls).toHaveLength(3);
    expect(calls[2].limit).toBe(6);
  });

  test("transitions read the pairs relation through the one reader", async () => {
    const { client, calls } = createFakeClient(() => ({
      data: [{ from_code: "open", to_code: "paid" }],
      error: null,
    }));
    const source = createPostgrestSource(DEF, client, {
      relation: "conformance_rows",
      transitions: {
        relation: "status_transitions",
        from: "from_code",
        to: "to_code",
      },
    });
    expect(await source.transitions?.(signal)).toEqual([["open", "paid"]]);
    expect(calls[0]).toMatchObject({
      relation: "status_transitions",
      select: "from_code,to_code",
      order: [],
    });
  });

  test("an option lookup reads the known values in one read, a typed text past the minimum length, or the first options, in label order", async () => {
    const { client, calls } = createFakeClient(() => ({
      data: [{ value: "c1", label: "Acme #1" }],
      error: null,
    }));
    const { options } = createPostgrestSource(DEF, client, {
      relation: "conformance_rows",
      lookups: {
        name: { relation: "people", value: "pid", label: "full_name" },
      },
    });
    expect(await options?.("name", { query: "ac%" }, signal)).toEqual([
      { value: "c1", label: "Acme #1" },
    ]);
    await options?.("name", { values: ["c1", "c2", "c1"] }, signal);
    await options?.("name", { query: "a" }, signal);
    const present =
      'pid.not.is.null,pid.neq."",full_name.not.is.null,full_name.neq.""';
    const order: [string, boolean][] = [
      ["full_name", true],
      ["pid", true],
    ];
    expect(
      calls.map(({ relation, select, or, order, limit }) => ({
        relation,
        select,
        or,
        order,
        limit,
      })),
    ).toEqual([
      {
        relation: "people",
        select: "value:pid,label:full_name",
        or: `and(${present},full_name.ilike."*ac\\\\%*")`,
        order,
        limit: 20,
      },
      {
        relation: "people",
        select: "value:pid,label:full_name",
        or: `and(${present},pid.in.("c1","c2"))`,
        order,
        limit: 2,
      },
      {
        relation: "people",
        select: "value:pid,label:full_name",
        or: `and(${present})`,
        order,
        limit: 20,
      },
    ]);
    await expect(
      options?.("name", { query: "a*" }, signal),
    ).rejects.toMatchObject({ code: "unsupported_character" });
  });

  test("with no lookup a field's options are its distinct values from the grid relation, and declared options never reach it", async () => {
    const { client, calls } = createFakeClient(() => ({
      data: [{ value: "x", count: 2 }],
      error: null,
    }));
    const { options } = createPostgrestSource(DEF, client, {
      relation: "conformance_rows",
    });
    expect(await options?.("note", { query: "xy" }, signal)).toEqual([
      { value: "x", label: "x" },
    ]);
    expect(calls[0]).toMatchObject({
      relation: "conformance_rows",
      select: "value:note,count()",
      or: 'and(note.not.is.null,note.neq."",note.ilike."*xy*")',
      order: [["note", true]],
      limit: 20,
    });
    const declared = await options?.("status", { query: "" }, signal);
    expect(Array.isArray(declared) && declared.length > 0).toBe(true);
    expect(calls).toHaveLength(1);
  });
});
