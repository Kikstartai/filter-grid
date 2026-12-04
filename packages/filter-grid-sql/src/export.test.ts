import { describe, expect, test } from "bun:test";

import {
  createServerSource,
  CSV_BOM,
  defaultQuery,
  SourceError,
  type GridRow,
} from "@kikstart/filter-grid";

import { TEST_DEF } from "./sql-def.fixture.ts";
import { DEFAULT_SQL_LIMITS } from "./sql-def.ts";
import {
  createSqlSource,
  walkExportPages,
  type SqlExecutor,
} from "./sql-source.ts";
import type { SqlQuery } from "./sql.ts";

const BASE = defaultQuery(TEST_DEF);
const CSV_EOL = "\r\n";
const signal = new AbortController().signal;

function id(at: number): string {
  return `018f4b5e-0000-7000-8000-${String(at).padStart(12, "0")}`;
}

function row(at: number): GridRow {
  return {
    id: id(at),
    number: at,
    created_at: new Date(Date.UTC(2026, 0, 1) + at * 60_000)
      .toISOString()
      .replace("Z", "000Z"),
    total: at * 100,
    status: "open",
    region: "north",
    name: at === 2 ? "=1+1" : `Name, ${at}`,
    note: null,
  };
}

interface Fake {
  execute: SqlExecutor;
  sent: SqlQuery[];
}

function createFake(count: number, pageSize = 1000): Fake {
  const all = Array.from({ length: count }, (_, at) => row(count - at));
  const sent: SqlQuery[] = [];
  const execute: SqlExecutor = async <T extends object>(sql: SqlQuery) => {
    sent.push(sql);
    if (sql.text.includes("thing_status_counts")) {
      return [{ value: "open", count }] as T[];
    }
    if (sql.text.includes(") capped")) {
      return [{ count }] as T[];
    }
    const after = sql.values.at(-1);
    const cursor = sql.text.includes("(t.created_at, t.id) <");
    const start = cursor ? all.findIndex((item) => item.id === after) + 1 : 0;
    return all.slice(start, start + pageSize + 1) as unknown as T[];
  };
  return { execute, sent };
}

function createExport(
  fake: Fake,
  exportLimit = DEFAULT_SQL_LIMITS.exportLimit,
) {
  const def = { ...TEST_DEF, exportLimit };
  return createServerSource(def, createSqlSource(def, fake.execute));
}

describe("export", () => {
  test("answers the whole result as CSV, a header first, in the columns asked for", async () => {
    const csv = await createExport(createFake(3)).fetchExport(
      BASE,
      { columns: ["number", "name", "total"] },
      signal,
    );
    expect(csv).toBe(
      [
        `${CSV_BOM}"Number","Name","Total"`,
        `3,"Name, 3",3.00`,
        `2,"'=1+1",2.00`,
        `1,"Name, 1",1.00`,
        "",
      ].join(CSV_EOL),
    );
  });

  test("with no columns named it sends every field that is not hidden", async () => {
    const text = await createExport(createFake(1)).fetchExport(
      BASE,
      {},
      signal,
    );
    expect(text.split(CSV_EOL)[0]).toBe(
      `${CSV_BOM}"ID","Number","Created","Total","Status","Region","Name","Note"`,
    );
    expect(text).toContain(',"Open","North",');
  });

  test("an unknown column is refused before anything runs", async () => {
    const fake = createFake(1);
    await expect(
      createExport(fake).fetchExport(
        BASE,
        { columns: ["number", "nope"] },
        signal,
      ),
    ).rejects.toMatchObject({
      code: "unknown_field",
      params: { field: "nope" },
    });
    expect(fake.sent).toEqual([]);
  });

  test("over the export limit it is refused with the limit, before any page is read", async () => {
    const fake = createFake(8);
    await expect(
      createExport(fake, 5).fetchExport(
        {
          ...BASE,
          filters: [{ field: "region", op: "in", values: ["north"] }],
        },
        {},
        signal,
      ),
    ).rejects.toMatchObject({ code: "export_too_large", params: { limit: 5 } });
    expect(fake.sent).toHaveLength(1);
    expect(fake.sent[0].text).toContain("LIMIT 6) capped");
  });

  test("a sort no index answers is refused like any read", async () => {
    await expect(
      createExport(createFake(1)).fetchExport(
        {
          ...BASE,
          filters: [{ field: "region", op: "in", values: ["north"] }],
          sort: [{ field: "region", direction: "desc" }],
        },
        {},
        signal,
      ),
    ).rejects.toMatchObject({ code: "sort_not_indexed" });
  });

  test("an application that wants no export sets the limit to zero", () => {
    expect(createExport(createFake(1), 0).features.export).toBe(false);
  });
});

describe("walkExportPages", () => {
  test("walks the keyset in pages after one count, for a host's own encoder", async () => {
    const fake = createFake(2500);
    const sizes: number[] = [];
    for await (const rows of walkExportPages(TEST_DEF, fake.execute, {
      ...BASE,
      filters: [{ field: "region", op: "in", values: ["north"] }],
    })) {
      sizes.push(rows.length);
    }
    expect(sizes).toEqual([1000, 1000, 500]);
    expect(fake.sent).toHaveLength(4);
    expect(fake.sent[0].text).toContain("LIMIT 50001) capped");
    expect(fake.sent[1].text).toEndWith("LIMIT 1001");
  });

  test("with every operation allowed a search exports in pages, under the def's export limit", async () => {
    const open = { ...TEST_DEF, exportLimit: 4 };
    const small = createFake(3);
    const pages: number[] = [];
    for await (const rows of walkExportPages(open, small.execute, {
      ...BASE,
      search: "name",
    })) {
      pages.push(rows.length);
    }
    expect(pages).toEqual([3]);
    const large = createFake(5);
    const refusal = await walkExportPages(open, large.execute, {
      ...BASE,
      search: "name",
    })
      .next()
      .catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(SourceError);
    expect(refusal).toMatchObject({
      code: "export_too_large",
      params: { limit: 4 },
    });
  });
});
