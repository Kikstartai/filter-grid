import { describe, expect, test } from "bun:test";

import {
  createGridSource,
  CSV_BOM,
  defaultQuery,
  EXPORT_CEILING,
  SourceError,
  type GridRow,
} from "@kikstart/filter-grid";

import { TEST_DEF } from "./sql-def.fixture.ts";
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

function createFake(count: number): Fake {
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
    const limit = Number(/LIMIT (\d+)$/.exec(sql.text)?.[1]);
    return all.slice(start, start + limit) as unknown as T[];
  };
  return { execute, sent };
}

function createExport(fake: Fake, exportCeiling = EXPORT_CEILING) {
  return createGridSource(
    TEST_DEF,
    createSqlSource(TEST_DEF, fake.execute, { exportCeiling }),
  );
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

  test("past the ceiling it is refused with the ceiling once the row after it is read, though no count could prove it", async () => {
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
    expect(fake.sent[0].text).toEndWith("LIMIT 7");
  });

  test("a result exactly at the ceiling is sent whole", async () => {
    const text = await createExport(createFake(5), 5).fetchExport(
      BASE,
      { columns: ["number"] },
      signal,
    );
    expect(text.split(CSV_EOL)).toHaveLength(7);
  });
});

describe("walkExportPages", () => {
  test("walks the keyset in pages, for an application's own encoder", async () => {
    const fake = createFake(2500);
    const sizes: number[] = [];
    for await (const rows of walkExportPages(TEST_DEF, fake.execute, {
      ...BASE,
      filters: [{ field: "region", op: "in", values: ["north"] }],
    })) {
      sizes.push(rows.length);
    }
    expect(sizes).toEqual([1000, 1000, 500]);
    expect(fake.sent).toHaveLength(3);
    expect(fake.sent[0].text).toEndWith("LIMIT 1001");
  });

  test("refuses as soon as the row past the ceiling arrives", async () => {
    const small = createFake(3);
    const pages: number[] = [];
    for await (const rows of walkExportPages(
      TEST_DEF,
      small.execute,
      { ...BASE, search: "name" },
      signal,
      null,
      4,
    )) {
      pages.push(rows.length);
    }
    expect(pages).toEqual([3]);
    const large = createFake(5);
    const refusal = await walkExportPages(
      TEST_DEF,
      large.execute,
      { ...BASE, search: "name" },
      signal,
      null,
      4,
    )
      .next()
      .catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(SourceError);
    expect(refusal).toMatchObject({
      code: "export_too_large",
      params: { limit: 4 },
    });
  });
});
