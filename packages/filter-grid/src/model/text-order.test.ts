import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import { compareText, foldCase } from "./text-order.ts";

function compareCodePoints(a: string, b: string): number {
  const left = Array.from(a, (char) => char.codePointAt(0) as number);
  const right = Array.from(b, (char) => char.codePointAt(0) as number);
  for (let at = 0; at < Math.min(left.length, right.length); at++) {
    if (left[at] !== right[at]) {
      return left[at] < right[at] ? -1 : 1;
    }
  }
  return Math.sign(left.length - right.length);
}

describe("text order", () => {
  test("is code point order, case first: capitals, then small letters, then accents and emoji", () => {
    const names = ["émile", "😀 smile", "zulu", "Zulu", "alpha", "Ａlpha", ""];
    expect([...names].sort(compareText)).toEqual([
      "",
      "Zulu",
      "alpha",
      "zulu",
      "émile",
      "Ａlpha",
      "😀 smile",
    ]);
  });

  test("puts a code point above U+FFFF after U+E000 to U+FFFF, where UTF-16 units would not", () => {
    expect(compareText("Ａ", "😀")).toBe(-1);
    expect("Ａ" < "😀").toBe(false);
  });

  test("agrees with comparing code points for any two texts", () => {
    fc.assert(
      fc.property(
        fc.string({ unit: "grapheme" }),
        fc.string({ unit: "grapheme" }),
        (a, b) => {
          expect(compareText(a, b)).toBe(compareCodePoints(a, b));
        },
      ),
    );
  });
});

describe("case folding", () => {
  test("is the simple lowercase mapping: İ is i, and Σ is σ even at the end of a word", () => {
    expect(foldCase("İstanbul")).toBe("istanbul");
    expect(foldCase("ΣΑΣ")).toBe("σασ");
    expect(foldCase("Émile ǅ")).toBe("émile ǆ");
    expect(foldCase("MiXeD")).toBe("mixed");
  });

  test("keeps the text's length in code points", () => {
    fc.assert(
      fc.property(fc.string({ unit: "grapheme" }), (text) => {
        expect(Array.from(foldCase(text)).length).toBe(Array.from(text).length);
      }),
    );
  });
});
