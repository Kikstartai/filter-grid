import { describe, expect, test } from "bun:test";

import {
  buildCountQuery,
  GROUP_LIMIT,
  isProblem,
  type BaseGridDef,
  type GridRow,
  type LanePage,
  type QueryState,
} from "@kikstart/filter-grid";
import {
  CONFORMANCE_DEF,
  toConformanceQuery,
} from "@kikstart/filter-grid/conformance";

import { printWhere } from "./postgrest.ts";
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
});

describe("the source", () => {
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
        field.key === "name" ? { ...field, digitGrouping: true } : field,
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
          sums: { amount: 6 },
        },
        {
          value: "_empty",
          label: null,
          count: 2,
          sums: { amount: 0.1 },
        },
        {
          value: "blue",
          label: null,
          count: 1,
          sums: { amount: 2 },
        },
      ],
    });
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

  test("supplies no export, which is the application's own function", () => {
    const { client } = createFakeClient(() => ({ data: [], error: null }));
    const source = createPostgrestSource(DEF, client, {
      relation: "conformance_rows",
    });
    expect(source.export).toBeUndefined();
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

describe("a calculated field", () => {
  test("is never selected, so the Data API is never asked for a column it does not have", async () => {
    const { client, calls } = createFakeClient(() => ({
      data: [],
      error: null,
    }));
    const def: BaseGridDef = {
      ...DEF,
      fields: [
        ...DEF.fields,
        {
          key: "doubled",
          label: "Doubled",
          type: "money",
          expression: "[amount] * 2",
        },
      ],
    };
    const functions = createPostgrestSource(def, client, {
      relation: "conformance_rows",
    });
    await functions.rows({ ...query({}), limit: 10 }, signal);
    expect(calls[0].select).toBeDefined();
    expect(calls[0].select?.split(",")).toContain("amount");
    expect(calls[0].select).not.toContain("doubled");
  });
});
