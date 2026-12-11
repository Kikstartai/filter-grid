import { describe, expect, test } from "bun:test";

import {
  defaultQuery,
  SourceError,
  type BaseGridDef,
  type Filter,
  type QueryState,
  normalizePageLimit,
  encodeRowCursor,
} from "@kikstart/filter-grid";
import { and, type SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import {
  bigint,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import {
  buildCursor,
  buildFilters,
  buildSearch,
  buildSorts,
  drizzleLanes,
  drizzleOptions,
  drizzlePaginate,
  drizzleRow,
  toPage,
} from "./pg.ts";

const things = pgTable("things", {
  id: uuid("id").primaryKey(),
  name: text("name").notNull(),
  note: text("note"),
  status: text("status").notNull(),
  tags: text("tags").array(),
  total: bigint("total", { mode: "number" }).notNull(),
  rate: numeric("rate"),
  created_at: timestamp("created_at", {
    withTimezone: true,
    mode: "string",
  }).notNull(),
});

const DEF: BaseGridDef = {
  id: "things",
  defaultSort: [{ field: "created_at", direction: "desc" }],
  searchFields: ["name", "total"],
  filters: ["name", "note", "status", "tags", "total", "rate", "created_at"],
  sorts: ["name", "total", "rate", "created_at"],
  fields: [
    { key: "id", label: "ID", type: "id" },
    { key: "name", label: "Name", type: "text" },
    { key: "note", label: "Note", type: "text", nullable: true },
    {
      key: "status",
      label: "Status",
      type: "enum",
      options: [
        { value: "open", label: "Open" },
        { value: "done", label: "Done" },
      ],
    },
    { key: "tags", label: "Tags", type: "array", nullable: true },
    { key: "total", label: "Total", type: "money" },
    { key: "rate", label: "Rate", type: "decimal", nullable: true },
    { key: "created_at", label: "Created", type: "datetime" },
  ],
};

const db = drizzle.mock();
const BASE = defaultQuery(DEF);
const ID = "018f4b5e-0000-7000-8000-000000000001";

function read(query: QueryState, limit = 50) {
  return db
    .select()
    .from(things)
    .where(
      and(
        buildFilters(DEF, things, query),
        buildSearch(DEF, things, query),
        buildCursor(DEF, things, query),
      ),
    )
    .orderBy(...buildSorts(DEF, things, query))
    .limit(normalizePageLimit(limit) + 1)
    .toSQL();
}

function where(...filters: Filter[]) {
  const sql = db
    .select()
    .from(things)
    .where(buildFilters(DEF, things, { ...BASE, filters }) as SQL)
    .toSQL();
  return { text: sql.sql.replace(/^.* where /, ""), params: sql.params };
}

describe("buildFilters", () => {
  test("blank and not blank take no value, and a text is blank when empty", () => {
    expect(where({ field: "note", op: "blank" })).toEqual({
      text: `("things"."note" is null or "things"."note" = $1)`,
      params: [""],
    });
    expect(where({ field: "note", op: "not_blank" }).text).toBe(
      `("things"."note" is not null and "things"."note" <> $1)`,
    );
    expect(where({ field: "tags", op: "blank" }).text).toBe(
      `("things"."tags" is null or cardinality("things"."tags") = 0)`,
    );
  });

  test("a negation keeps a missing value only on a field that may be blank", () => {
    expect(where({ field: "note", op: "neq", value: " a " })).toEqual({
      text: `("things"."note" <> $1 or "things"."note" is null)`,
      params: ["a"],
    });
    expect(where({ field: "name", op: "not_contains", value: "5%" })).toEqual({
      text: `"things"."name" not ilike $1`,
      params: ["%5\\%%"],
    });
  });

  test("an excluded range is its two sides, never a NOT", () => {
    expect(
      where({ field: "rate", op: "not_between", min: "1", max: "2" }).text,
    ).toBe(
      `(("things"."rate" < $1 or "things"."rate" > $2) or "things"."rate" is null)`,
    );
  });

  test("a list matches any of its values, an array by overlap", () => {
    expect(
      where({ field: "status", op: "in", values: ["open", "done"] }),
    ).toEqual({
      text: `"things"."status" in ($1, $2)`,
      params: ["open", "done"],
    });
    expect(where({ field: "tags", op: "none_of", values: ["gift"] })).toEqual({
      text: `(not "things"."tags" && $1 or "things"."tags" is null)`,
      params: [["gift"]],
    });
  });

  test("Match any joins the filters with OR", () => {
    expect(
      where(
        { field: "status", op: "in", values: ["open"] },
        { field: "total", op: "gt", value: "5" },
      ).text,
    ).toBe(`("things"."status" = $1 and "things"."total" > $2)`);
    const any = db
      .select()
      .from(things)
      .where(
        buildFilters(DEF, things, {
          ...BASE,
          combine: "or",
          filters: [
            { field: "status", op: "in", values: ["open"] },
            { field: "total", op: "gt", value: "5" },
          ],
        }),
      )
      .toSQL();
    expect(any.sql).toEndWith(
      `where ("things"."status" = $1 or "things"."total" > $2)`,
    );
  });

  test("a request the def cannot answer is refused before any SQL", () => {
    expect(() =>
      buildFilters(DEF, things, {
        ...BASE,
        filters: [{ field: "status", op: "contains", value: "op" }],
      }),
    ).toThrow(SourceError);
    expect(() =>
      buildFilters(DEF, things, {
        ...BASE,
        filters: [{ field: "created_at", op: "in_period", period: "today" }],
      }),
    ).toThrow(SourceError);
  });
});

describe("buildSearch", () => {
  test("each word matches a text field by its text and a number field by its value", () => {
    const sql = read({ ...BASE, search: "ab 12" });
    expect(sql.sql).toContain(
      `"things"."name" ilike $1 and ("things"."name" ilike $2 or "things"."total" = $3)`,
    );
    expect(sql.params.slice(0, 3)).toEqual(["%ab%", "%12%", "1200"]);
  });
});

describe("buildSorts and buildCursor", () => {
  test("the key follows the first sort's direction, and the page reads one row past the limit", () => {
    const sql = read({ ...BASE, sort: [{ field: "total", direction: "asc" }] });
    expect(sql.sql).toEndWith(
      `order by "things"."total" asc, "things"."id" asc limit $1`,
    );
    expect(sql.params).toEqual([51]);
    expect(read(BASE, 1_000_000).params).toEqual([1001]);
  });

  test("keys that are never blank and run one way compare as a row", () => {
    const sql = read({
      ...BASE,
      cursor: encodeRowCursor(DEF, BASE, {
        created_at: "2026-01-01T00:00:00Z",
        id: ID,
      }),
    });
    expect(sql.sql).toContain(
      `("things"."created_at", "things"."id") < (cast($1 as timestamp with time zone), cast($2 as uuid))`,
    );
  });

  test("a blank sort value pages on past the blanks", () => {
    const sorted: QueryState = {
      ...BASE,
      sort: [{ field: "rate", direction: "asc" }],
    };
    const query: QueryState = {
      ...sorted,
      cursor: encodeRowCursor(DEF, sorted, { rate: 1.5, id: ID }),
    };
    expect(read(query).sql).toContain(
      `(("things"."rate" > $1 or "things"."rate" is null) or ("things"."rate" = $2 and "things"."id" > $3))`,
    );
  });

  test("a forged cursor is refused", () => {
    expect(() => read({ ...BASE, cursor: "garbage" })).toThrow(
      "invalid_cursor",
    );
    expect(() =>
      read({
        ...BASE,
        cursor: encodeRowCursor(DEF, BASE, {
          created_at: "not a date",
          id: ID,
        }),
      }),
    ).toThrow("invalid_cursor");
  });
});

describe("toPage", () => {
  test("the row past the limit becomes the next cursor, and values take their wire form", () => {
    const rows = [1, 2, 3].map((n) => ({
      id: `018f4b5e-0000-7000-8000-00000000000${n}`,
      created_at: `2026-01-0${n} 10:00:00+00`,
      total: n,
    }));
    const page = toPage(DEF, BASE, rows, 2);
    expect(page.rows.map((row) => row.created_at)).toEqual([
      "2026-01-01T10:00:00Z",
      "2026-01-02T10:00:00Z",
    ]);
    const next = read({ ...BASE, cursor: page.nextCursor });
    expect(next.params.slice(0, 2)).toEqual([
      "2026-01-02T10:00:00Z",
      rows[1].id,
    ]);
    expect(toPage(DEF, BASE, rows, 3).nextCursor).toBeNull();
  });
});

const SUMMED: BaseGridDef = {
  ...DEF,
  laneField: "status",
  totalFields: ["total"],
  groups: ["status", "note"],
};

function recording(answer: (text: string) => unknown[][]) {
  const texts: string[] = [];
  const client = {
    query: async ({ text }: { text: string }) => {
      texts.push(text);
      return { rows: answer(text), fields: [] };
    },
  };
  return { db: drizzle({ client: client as never }), texts };
}

describe("drizzlePaginate", () => {
  test("a group level buckets a text's empty value with its blanks and keeps the largest groups", async () => {
    const { db: grouping, texts } = recording((text) =>
      text.includes("group by")
        ? [
            ["note a", null, 5, "500"],
            [null, null, 2, "20"],
          ]
        : [[7, "520"]],
    );
    const answer = await drizzlePaginate(grouping, things, SUMMED, {
      ...BASE,
      group: ["note"],
      limit: 50,
      includeCount: true,
      includeTotals: true,
    });
    expect(texts[0]).toBe(
      `select nullif("things"."note", '')::text, null, count(*), sum("total") from "things" group by nullif("things"."note", '') order by count(*) desc, nullif("things"."note", '') asc nulls last limit $1`,
    );
    expect(answer).toEqual({
      groups: [
        { value: "note a", label: null, count: 5, sums: { total: 500 } },
        { value: "_empty", label: null, count: 2, sums: { total: 20 } },
      ],
      truncated: false,
      count: 7,
      totals: [{ field: "total", available: true, sum: 520, rows: 7 }],
    });
  });

  test("a def with no totals groups with no sums", async () => {
    const { db: grouping } = recording(() => [["note a", null, 5]]);
    const answer = await drizzlePaginate(
      grouping,
      things,
      { ...SUMMED, totalFields: [] },
      { ...BASE, group: ["note"], limit: 50 },
    );
    expect(answer).toEqual({
      groups: [{ value: "note a", label: null, count: 5, sums: {} }],
      truncated: false,
    });
  });

  test("a limit of 0 reads only the summary", async () => {
    const { db: counting, texts } = recording(() => [[3]]);
    const answer = await drizzlePaginate(counting, things, SUMMED, {
      ...BASE,
      limit: 0,
      includeCount: true,
    });
    expect(texts).toEqual([`select count(*) from "things"`]);
    expect(answer).toEqual({ rows: [], nextCursor: null, count: 3 });
  });
});

describe("drizzleLanes, drizzleOptions and drizzleRow", () => {
  test("each lane reads its own page through a lateral join, and its count beside it", async () => {
    const { db: laning, texts } = recording((text) =>
      text.includes("group by") ? [["open", 4]] : [],
    );
    const answer = await drizzleLanes(laning, things, SUMMED, {
      ...BASE,
      lanes: ["open", "done"],
      limit: 2,
      includeCounts: true,
    });
    expect(texts).toMatchSnapshot();
    expect(answer).toEqual({
      lanes: [
        { lane: "open", rows: [], nextCursor: null, count: 4 },
        { lane: "done", rows: [], nextCursor: null, count: 0 },
      ],
    });
  });

  test("a field's options group its values, least label first, and a typed text matches the label", async () => {
    const { db: listing, texts } = recording(() => [["note a", "note a"]]);
    const answer = await drizzleOptions(listing, things, SUMMED, "note", {
      query: "no",
    });
    expect(texts).toMatchSnapshot();
    expect(answer).toEqual([{ value: "note a", label: "note a" }]);
  });

  test("a declared field's options never reach the database", async () => {
    const { db: listing, texts } = recording(() => []);
    expect(
      await drizzleOptions(listing, things, SUMMED, "status", { query: "do" }),
    ).toEqual([{ value: "done", label: "Done" }]);
    expect(texts).toEqual([]);
  });

  test("a row is read by its key, and a key that cannot name one reads as none", async () => {
    const { db: reading, texts } = recording(() => []);
    expect(await drizzleRow(reading, things, SUMMED, ID.toUpperCase())).toBe(
      null,
    );
    expect(await drizzleRow(reading, things, SUMMED, "nope")).toBe(null);
    expect(texts).toMatchSnapshot();
  });
});
