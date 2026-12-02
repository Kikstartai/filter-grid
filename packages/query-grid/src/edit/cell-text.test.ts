import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import { validateCellValue } from "../model/cell-validate.ts";
import { sameCellValue } from "../model/edits.ts";
import type { GridValue } from "../model/grid-def.ts";
import {
  formatCellText,
  parseCellText,
  type CellTextOptions,
} from "./cell-text.ts";
import { EDIT_FIELDS, editField } from "../model/edit.fixture.ts";

const LOCALES = ["en", "en-ZA", "de", "fr", "de-CH", "ar-EG-u-nu-latn", "hi"];

function parse(key: string, text: string, options?: CellTextOptions) {
  const result = parseCellText(editField(key), text, options);
  return result.ok ? result.value : result.code;
}

describe("parsing cell text", () => {
  test("text is kept as typed, and empty text clears", () => {
    expect(parse("title", " Hello ")).toBe(" Hello ");
    expect(parse("title", "")).toBe("");
    expect(parse("note", "")).toBeNull();
    expect(parse("points", "  ")).toBeNull();
    expect(parse("tags", "")).toEqual([]);
  });

  test("numbers read the locale's marks, a minus or brackets", () => {
    expect(parse("points", "1,234")).toBe(1234);
    expect(parse("points", "1.234", { locale: "de" })).toBe(1234);
    expect(parse("points", "-12")).toBe(-12);
    expect(parse("points", "(12)")).toBe(-12);
    expect(parse("points", "1.5")).toBe("not_a_whole_number");
    expect(parse("points", "twelve")).toBe("not_a_number");
    expect(parse("ratio", "1,5", { locale: "de" })).toBe(1.5);
    expect(parse("ratio", "1.5", { locale: "fr" })).toBe(1.5);
    expect(parse("ratio", "0.1234567891")).toBe("too_many_decimals");
    expect(parse("ratio", "1.2.3")).toBe("not_a_number");
  });

  test("money is typed in major units and held in cents, never rounded", () => {
    expect(parse("budget", "1160")).toBe(116000);
    expect(parse("budget", "R 1 160,00", { locale: "fr" })).toBe(116000);
    expect(parse("budget", "1,5")).toBe("not_a_number");
    expect(parse("budget", "1,160.00")).toBe(116000);
    expect(parse("budget", "ZAR 12.5")).toBe(1250);
    expect(parse("budget", "zar12.50")).toBe(1250);
    expect(parse("budget", "(3.20)")).toBe(-320);
    expect(parse("budget", "1.005")).toBe("too_many_decimals");
    expect(parse("budget", "$5")).toBe("not_a_number");
  });

  test("yes and no take the usual words, ignoring case", () => {
    for (const word of ["yes", "YES", "true", "1", "✓"]) {
      expect(parse("done", word)).toBe(true);
    }
    for (const word of ["no", "False", "0", "x", "X"]) {
      expect(parse("done", word)).toBe(false);
    }
    expect(parse("done", "maybe")).toBe("not_yes_no");
    expect(parse("done", "")).toBeNull();
  });

  test("an option is its label or its value, ignoring case and outer spaces", () => {
    expect(parse("status", " in review ")).toBe("in_review");
    expect(parse("status", "IN_REVIEW")).toBe("in_review");
    expect(parse("status", "shipped")).toBe("not_an_option");
  });

  test("several options split on commas and new lines", () => {
    expect(parse("tags", "Bug, interface\napi")).toEqual(["bug", "ui", "api"]);
    expect(parse("tags", "bug, bug")).toEqual(["bug"]);
    expect(parse("tags", "bug, nope")).toBe("not_an_option");
  });

  test("a date is ISO text, or whatever the given reader takes", () => {
    expect(parse("due", "2026-03-04")).toBe("2026-03-04");
    expect(parse("due", "2026-02-30")).toBe("not_a_date");
    expect(parse("due", "4 March")).toBe("not_a_date");
    const parseDate = (text: string) =>
      text === "4 March" ? "2026-03-04" : null;
    expect(parse("due", "4 March", { parseDate })).toBe("2026-03-04");
  });

  test("a date-time is read to the minute in local time", () => {
    const value = parse("seen_at", "2026-03-04 10:30");
    expect(value).toBe(new Date(2026, 2, 4, 10, 30).toISOString());
    expect(parse("seen_at", "2026-03-04T25:00")).toBe("not_a_date");
    expect(parse("seen_at", "tomorrow")).toBe("not_a_date");
  });

  test("the editing text drops separators and symbols", () => {
    expect(formatCellText(editField("budget"), 116000)).toBe("1160.00");
    expect(formatCellText(editField("budget"), -5, { locale: "de" })).toBe(
      "-0,05",
    );
    expect(formatCellText(editField("points"), 1234567)).toBe("1234567");
    expect(formatCellText(editField("ratio"), 1234.5, { locale: "de" })).toBe(
      "1234,5",
    );
    expect(formatCellText(editField("status"), "in_review")).toBe("In review");
    expect(formatCellText(editField("tags"), ["bug", "ui"])).toBe(
      "Bug, Interface",
    );
    expect(formatCellText(editField("note"), null)).toBe("");
  });
});

const day = fc
  .date({
    min: new Date(Date.UTC(1900, 0, 1)),
    max: new Date(Date.UTC(2200, 0, 1)),
    noInvalidDate: true,
  })
  .map((date) => date.toISOString().slice(0, 10));
const minute = fc
  .date({
    min: new Date(Date.UTC(1971, 0, 1)),
    max: new Date(Date.UTC(2200, 0, 1)),
    noInvalidDate: true,
  })
  .map((date) => {
    date.setSeconds(0, 0);
    return date.toISOString();
  });
const plainText = fc
  .string({ maxLength: 40 })
  .filter((text) => text !== "" && !text.includes("\u0000"));

const VALUES: Record<string, fc.Arbitrary<GridValue>> = {
  title: plainText,
  note: fc.option(plainText, { nil: null }),
  points: fc.option(fc.maxSafeInteger(), { nil: null }),
  ratio: fc.option(
    fc
      .tuple(fc.integer({ min: -1_000_000, max: 1_000_000 }), fc.nat(999_999))
      .map(([whole, micro]) => Number(`${whole}.${micro}`)),
    { nil: null },
  ),
  budget: fc.maxSafeInteger(),
  done: fc.boolean(),
  status: fc.constantFrom("open", "in_review", "done"),
  tags: fc.uniqueArray(fc.constantFrom("bug", "ui", "api", "docs"), {
    maxLength: 3,
  }),
  due: fc.option(day, { nil: null }),
  seen_at: fc.option(minute, { nil: null }),
};

const cases = fc
  .constantFrom(...EDIT_FIELDS.filter((field) => field.key !== "id"))
  .chain((field) =>
    fc.tuple(
      fc.constant(field),
      VALUES[field.key],
      fc.constantFrom(...LOCALES),
    ),
  );

describe("cell text properties", () => {
  test("round trip: the text a value is edited as parses back to the value", () => {
    fc.assert(
      fc.property(cases, ([field, value, locale]) => {
        const text = formatCellText(field, value, { locale });
        const parsed = parseCellText(field, text, { locale });
        expect(parsed.ok).toBe(true);
        if (parsed.ok) {
          expect(sameCellValue(field, parsed.value, value)).toBe(true);
          expect(validateCellValue(field, parsed.value)).toBeNull();
        }
      }),
      { numRuns: 2000 },
    );
  });

  test("canonical form: text that parses formats to text that parses to the same value and formats the same", () => {
    const typed = fc.oneof(
      fc.string({ maxLength: 16 }),
      fc.stringMatching(/^[ (-]?[R$€]? ?[0-9][0-9 .,]{0,12}\)?$/),
      fc.constantFrom("yes", "No", "✓", "x", "Open", "in review", "bug, ui"),
      day,
    );
    fc.assert(
      fc.property(
        fc.constantFrom(...EDIT_FIELDS),
        typed,
        fc.constantFrom(...LOCALES),
        (field, text, locale) => {
          const first = parseCellText(field, text, { locale });
          if (!first.ok) {
            expect(first.params.field).toBe(field.key);
            return;
          }
          const canonical = formatCellText(field, first.value, { locale });
          const second = parseCellText(field, canonical, { locale });
          expect(second.ok).toBe(true);
          if (second.ok) {
            expect(sameCellValue(field, second.value, first.value)).toBe(true);
            expect(formatCellText(field, second.value, { locale })).toBe(
              canonical,
            );
          }
        },
      ),
      { numRuns: 3000 },
    );
  });

  test("parsing never throws and never returns a number that is not finite", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...EDIT_FIELDS),
        fc.string({ maxLength: 30, unit: "grapheme" }),
        fc.constantFrom(...LOCALES),
        (field, text, locale) => {
          const parsed = parseCellText(field, text, { locale });
          if (parsed.ok && typeof parsed.value === "number") {
            expect(Number.isFinite(parsed.value)).toBe(true);
          }
        },
      ),
      { numRuns: 2000 },
    );
  });
});
