import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import {
  CSV_BOM,
  encodeCsv,
  encodeCsvCell,
  encodeCsvHeader,
  encodeCsvRow,
  encodeCsvRows,
  formatExportValue,
  listExportFields,
} from "./csv.ts";
import { TEST_DEF } from "./grid-def.fixture.ts";
import type { BaseFieldDef, BaseGridDef, GridRow } from "./grid-def.ts";
import { createGridSource } from "./data-source.ts";
import { createMemorySource, encodeMemoryExport } from "./memory-source.ts";
import { defaultQuery } from "./query-actions.ts";
import { FC_PARAMS, FC_TIMEOUT } from "./query.fixture.ts";
import { withScope } from "./scope.ts";

const TEXT: BaseFieldDef = { key: "name", label: "Name", type: "text" };
const MONEY: BaseFieldDef = { key: "total", label: "Total", type: "money" };
const COUNT: BaseFieldDef = { key: "delta", label: "Delta", type: "integer" };
const TAGS: BaseFieldDef = {
  key: "tags",
  label: "Tags",
  type: "array",
  options: [{ value: "a", label: "Alpha" }],
};
const STATUS = TEST_DEF.fields.find((field) => field.key === "status")!;

describe("a CSV cell", () => {
  test("text that a spreadsheet would run as a formula is led by an apostrophe", () => {
    expect(encodeCsvCell("=SUM(A1:A9)")).toBe(`"'=SUM(A1:A9)"`);
    expect(encodeCsvCell("+27 82 000")).toBe(`"'+27 82 000"`);
    expect(encodeCsvCell("-cmd|' /C calc'!A0")).toBe(`"'-cmd|' /C calc'!A0"`);
    expect(encodeCsvCell("@import")).toBe(`"'@import"`);
    expect(encodeCsvCell("  =1+1")).toBe(`"'  =1+1"`);
    expect(encodeCsvCell("\tTab")).toBe(`"'\tTab"`);
    expect(encodeCsvCell("\rReturn")).toBe(`"'\rReturn"`);
    expect(encodeCsvCell("＝1+1")).toBe(`"'＝1+1"`);
    expect(encodeCsvCell('=HYPERLINK("http://x","y")')).toBe(
      `"'=HYPERLINK(""http://x"",""y"")"`,
    );
  });

  test("a number the encoder wrote keeps its sign", () => {
    expect(encodeCsvCell("-5", true)).toBe("-5");
    expect(encodeCsvCell("-5")).toBe(`"'-5"`);
  });

  test("every text cell is quoted, so no separator of any locale splits it", () => {
    expect(encodeCsvCell("plain")).toBe('"plain"');
    expect(encodeCsvCell("a,b")).toBe('"a,b"');
    expect(encodeCsvCell("a;=1+1")).toBe('"a;=1+1"');
    expect(encodeCsvCell('say "hi"')).toBe('"say ""hi"""');
    expect(encodeCsvCell("two\nlines")).toBe('"two\nlines"');
    expect(encodeCsvCell(" padded ")).toBe('" padded "');
    expect(encodeCsvCell("")).toBe("");
  });
});

describe("a value in an export", () => {
  test("money is major units, an option its label, a list its labels, empty is empty", () => {
    expect(formatExportValue(MONEY, 123456)).toBe("1234.56");
    expect(formatExportValue(MONEY, -50)).toBe("-0.50");
    expect(formatExportValue(STATUS, "open")).toBe("Open");
    expect(formatExportValue(TAGS, ["a", "b"])).toBe("Alpha, b");
    expect(formatExportValue(TEXT, null)).toBe("");
    expect(formatExportValue(COUNT, 7)).toBe("7");
    expect(
      formatExportValue({ key: "ok", label: "Ok", type: "boolean" }, false),
    ).toBe("false");
  });

  test("a negative number stays a number and a negative-looking text does not", () => {
    const rows: GridRow[] = [{ id: "1", name: "-1+1", total: -150, delta: -3 }];
    expect(encodeCsvRows([TEXT, MONEY, COUNT], rows)).toBe(
      `"'-1+1",-1.50,-3\r\n`,
    );
  });

  test("a number a driver hands over as a string is written as the same number", () => {
    const rows = [
      { id: "1", total: "-150", delta: "-3" },
    ] as unknown as GridRow[];
    expect(encodeCsvRows([MONEY, COUNT], rows)).toBe(`-1.50,-3\r\n`);
  });

  test("text held in a number field is still neutralised", () => {
    const rows = [{ id: "1", delta: "=1+1" }] as unknown as GridRow[];
    expect(encodeCsvRows([COUNT], rows)).toBe(`"'=1+1"\r\n`);
  });

  test("an option label of a number field is text, and is neutralised like any", () => {
    const rated: BaseFieldDef = {
      ...COUNT,
      options: [{ value: "1", label: "=HYPERLINK(1)" }],
    };
    expect(encodeCsvRows([rated], [{ id: "1", delta: 1 }])).toBe(
      `"'=HYPERLINK(1)"\r\n`,
    );
  });
});

describe("the columns and the file", () => {
  test("no columns named means every field that is not hidden, in the def's order", () => {
    const def: BaseGridDef = {
      ...TEST_DEF,
      fields: TEST_DEF.fields.map((field) =>
        field.key === "id" ? { ...field, hidden: true } : field,
      ),
    };
    expect(listExportFields(def).map((field) => field.key)).toEqual([
      "number",
      "created_at",
      "total",
      "status",
      "region",
      "name",
      "note",
    ]);
    expect(
      listExportFields(def, ["name", "id", "nope", "name"]).map(
        (field) => field.key,
      ),
    ).toEqual(["name", "id"]);
  });

  test("the file starts with a byte order mark and a header of labels, and ends each line with CRLF", () => {
    const csv = encodeCsv(
      [TEXT, MONEY],
      [
        { id: "1", name: "Ann", total: 100 },
        { id: "2", name: "=Bob", total: 250 },
      ],
    );
    expect(csv).toBe(
      `${CSV_BOM}"Name","Total"\r\n"Ann",1.00\r\n"'=Bob",2.50\r\n`,
    );
  });

  test("an instant is written in UTC with Z, whatever offset it was read with", () => {
    const at: BaseFieldDef = { key: "at", label: "At", type: "datetime" };
    expect(formatExportValue(at, "2026-03-03T10:30:00.120000+02:00")).toBe(
      "2026-03-03T08:30:00.12Z",
    );
    expect(formatExportValue(at, "2026-03-03 08:30:00Z")).toBe(
      "2026-03-03T08:30:00Z",
    );
  });
});

describe("the in-memory source exports what the query matches", () => {
  const rows: GridRow[] = [
    { id: "a", number: 2, total: 100, status: "open", name: "x" },
    { id: "b", number: 1, total: 300, status: "done", name: "=y" },
    { id: "c", number: 3, total: 200, status: "open", name: "z" },
  ];
  const signal = new AbortController().signal;
  const sorted = {
    ...defaultQuery(TEST_DEF),
    sort: [{ field: "number", direction: "asc" as const }],
  };
  const files: string[] = [];
  const source = createGridSource(
    TEST_DEF,
    {
      ...createMemorySource(TEST_DEF, rows),
      export: async ({ columns, fileName: _, ...query }) => {
        files.push(encodeMemoryExport(TEST_DEF, rows, query, columns));
      },
    },
    { holdsAllRows: true },
  );

  test("every matching row, sorted as the grid is, in the columns asked for", async () => {
    files.length = 0;
    await source.fetchExport(
      {
        ...sorted,
        filters: [{ field: "status", op: "in", values: ["open"] }],
      },
      { columns: ["number", "name", "total"], fileName: "rows.csv" },
      signal,
    );
    expect(files).toEqual([
      `${CSV_BOM}"Number","Name","Total"\r\n2,"x",1.00\r\n3,"z",2.00\r\n`,
    ]);
  });

  test("a scope narrows the export like every other read", async () => {
    files.length = 0;
    const scoped = withScope(source, {
      filters: [{ field: "status", op: "in", values: ["done"] }],
    });
    await scoped.fetchExport(
      sorted,
      { columns: ["name"], fileName: "rows.csv" },
      signal,
    );
    expect(files).toEqual([`${CSV_BOM}"Name"\r\n"'=y"\r\n`]);
  });
});

const FORMULA = /^(\s*[=+\-@＝＋－＠]|[\t\r])/;

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let at = 0;
  while (at <= line.length) {
    if (line[at] !== '"') {
      const end = line.indexOf(",", at);
      const stop = end < 0 ? line.length : end;
      cells.push(line.slice(at, stop));
      at = stop + 1;
      continue;
    }
    let cell = "";
    at += 1;
    while (at < line.length) {
      if (line[at] === '"' && line[at + 1] === '"') {
        cell += '"';
        at += 2;
        continue;
      }
      if (line[at] === '"') {
        break;
      }
      cell += line[at];
      at += 1;
    }
    cells.push(cell);
    at += 2;
  }
  return cells;
}

describe("csv properties", () => {
  test(
    "a row reads back as its cells, text led by an apostrophe only where a spreadsheet would run it, ending in one CRLF",
    () => {
      const text = fc.oneof(
        fc.string({ maxLength: 12 }),
        fc.string({
          unit: fc.constantFrom('"', ",", "\r", "\n", "\t", " ", "=", "-", "a"),
          maxLength: 8,
        }),
      );
      const number = fc
        .oneof(
          fc.integer(),
          fc.double({ noNaN: true, noDefaultInfinity: true }),
        )
        .map(String);
      const cell = fc.oneof(
        text.map((value) => ({ value, numeric: false })),
        number.map((value) => ({ value, numeric: true })),
      );
      fc.assert(
        fc.property(fc.array(cell, { minLength: 1, maxLength: 6 }), (cells) => {
          const line = encodeCsvRow(
            cells.map(({ value, numeric }) => encodeCsvCell(value, numeric)),
          );
          expect(line.endsWith("\r\n")).toBe(true);
          const parsed = parseCsvLine(line.slice(0, -2));
          expect(parsed).toHaveLength(cells.length);
          cells.forEach(({ value, numeric }, index) => {
            const led = !numeric && FORMULA.test(value);
            expect(parsed[index]).toBe(led ? `'${value}` : value);
            expect(!numeric && FORMULA.test(parsed[index])).toBe(false);
          });
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );
});

describe("the header", () => {
  test("is the quoted labels of the fields, as one row", () => {
    expect(encodeCsvHeader([TEXT, MONEY])).toBe(`"Name","Total"\r\n`);
    expect(encodeCsvHeader([{ ...TEXT, label: "=Sum" }])).toBe(`"'=Sum"\r\n`);
  });
});
