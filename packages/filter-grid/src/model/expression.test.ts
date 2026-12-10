import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import {
  parseExpression,
  type ExpressionNode,
  type ExpressionOp,
} from "./expression.ts";
import { getFieldValue } from "./field-value.ts";
import type { BaseFieldDef } from "./grid-def.ts";
import { FC_PARAMS, FC_TIMEOUT } from "./query.fixture.ts";

const PARAMS = FC_PARAMS;
const TIMEOUT = FC_TIMEOUT;

const PRECEDENCE: Record<ExpressionNode["type"], number> = {
  binary: 0,
  negate: 3,
  number: 4,
  field: 4,
};

function precedenceOf(node: ExpressionNode): number {
  if (node.type !== "binary") {
    return PRECEDENCE[node.type];
  }
  return node.op === "+" || node.op === "-" ? 1 : 2;
}

function wrap(node: ExpressionNode, gap: string, below: number): string {
  const text = printExpression(node, gap);
  return precedenceOf(node) < below ? `(${gap}${text}${gap})` : text;
}

// The fewest brackets that keep the tree: a left operand of the same precedence needs none, a right one does.
function printExpression(node: ExpressionNode, gap = ""): string {
  switch (node.type) {
    case "number":
      return String(node.value);
    case "field":
      return `[${node.key}]`;
    case "negate":
      return `-${wrap(node.operand, gap, 3)}`;
    case "binary": {
      const own = precedenceOf(node);
      return `${wrap(node.left, gap, own)}${gap}${node.op}${gap}${wrap(node.right, gap, own + 1)}`;
    }
  }
}

const arbitraryLiteral = fc
  .tuple(fc.nat({ max: 1_000_000 }), fc.option(fc.nat({ max: 9999 })))
  .map(([whole, fraction]) =>
    Number(fraction === null ? `${whole}` : `${whole}.${fraction}`),
  );

const arbitraryKey = fc.stringMatching(/^[a-z_][a-z0-9_]{0,8}$/);

const { node: arbitraryNode } = fc.letrec<{ node: ExpressionNode }>((tie) => ({
  node: fc.oneof(
    { depthSize: "small", withCrossShrink: true },
    arbitraryLiteral.map(
      (value): ExpressionNode => ({ type: "number", value }),
    ),
    arbitraryKey.map((key): ExpressionNode => ({ type: "field", key })),
    tie("node").map((operand): ExpressionNode => ({ type: "negate", operand })),
    fc
      .tuple(
        fc.constantFrom<ExpressionOp>("+", "-", "*", "/"),
        tie("node"),
        tie("node"),
      )
      .map(
        ([op, left, right]): ExpressionNode => ({
          type: "binary",
          op,
          left,
          right,
        }),
      ),
  ),
}));

const ALPHABET = [..."0123456789.+-*/()[] ab_xZ<'"];

describe("a calculated field's expression", () => {
  test("reads references, literals, the four operators, unary minus and brackets", () => {
    expect(parseExpression("[price] * [stock]")).toEqual({
      type: "binary",
      op: "*",
      left: { type: "field", key: "price" },
      right: { type: "field", key: "stock" },
    });
    expect(parseExpression(" -( [a] + 1.5 ) / 2 ")).toEqual({
      type: "binary",
      op: "/",
      left: {
        type: "negate",
        operand: {
          type: "binary",
          op: "+",
          left: { type: "field", key: "a" },
          right: { type: "number", value: 1.5 },
        },
      },
      right: { type: "number", value: 2 },
    });
  });

  test("binds * and / tighter than + and -, and each pair from the left", () => {
    expect(printExpression(parseExpression("1 + 2 * 3")!)).toBe("1+2*3");
    expect(parseExpression("8 - 2 - 1")).toEqual(
      parseExpression("(8 - 2) - 1"),
    );
    expect(parseExpression("8 / 2 / 2")).toEqual(
      parseExpression("(8 / 2) / 2"),
    );
  });

  test("refuses anything outside the grammar", () => {
    for (const text of [
      "",
      "   ",
      "[price] *",
      "* [price]",
      "sum([a])",
      "[Price]",
      "[a b]",
      "[]",
      "1 < 2",
      "'a'",
      "[a] [b]",
      "2 3",
      "()",
      "(1",
      "1)",
      "1..2",
      ".5",
      "1.",
      "+1",
      "1 % 2",
      "1e3",
    ]) {
      expect(parseExpression(text)).toBeNull();
    }
  });

  test(
    "prints and reads back to the same tree, with or without spaces",
    () => {
      fc.assert(
        fc.property(
          arbitraryNode,
          fc.constantFrom("", " ", "  "),
          (node, gap) => {
            expect(parseExpression(printExpression(node, gap))).toEqual(node);
          },
        ),
        PARAMS,
      );
    },
    TIMEOUT,
  );

  test(
    "any text it reads prints to a text that reads as the same tree",
    () => {
      fc.assert(
        fc.property(
          fc.array(fc.constantFrom(...ALPHABET), { maxLength: 24 }),
          (chars) => {
            const node = parseExpression(chars.join(""));
            if (node) {
              expect(parseExpression(printExpression(node))).toEqual(node);
            }
          },
        ),
        PARAMS,
      );
    },
    TIMEOUT,
  );
});

describe("a field's value", () => {
  const calculated = (
    expression: string,
    type: BaseFieldDef["type"] = "money",
  ): BaseFieldDef => ({ key: "calc", label: "Calc", type, expression });

  test("is the row's own value for a stored field", () => {
    const name: BaseFieldDef = { key: "name", label: "Name", type: "text" };
    expect(getFieldValue(name, { name: "Lamp" })).toBe("Lamp");
    expect(getFieldValue(name, { name: ["a"] })).toEqual(["a"]);
    expect(getFieldValue(name, {})).toBeNull();
  });

  test("works out a calculated field from the row's numbers, whatever text they arrive as", () => {
    const value = calculated("[price] * [stock]");
    expect(getFieldValue(value, { price: "2.00", stock: 10 })).toBe(20);
    expect(getFieldValue(value, { price: 2.5, stock: "4" })).toBe(10);
    expect(
      getFieldValue(calculated("[a] + [b] * 2 - -[c]"), { a: 1, b: 2, c: 3 }),
    ).toBe(8);
  });

  test("is no value when an operand is blank or not a number", () => {
    const value = calculated("[price] * [stock]");
    for (const stock of [null, "", "  ", "many", true, ["1"]]) {
      expect(getFieldValue(value, { price: 2, stock })).toBeNull();
    }
    expect(getFieldValue(value, { price: 2 })).toBeNull();
  });

  test("is no value on a division by zero or a result too large to hold", () => {
    const share = calculated("[total] / [count]");
    expect(getFieldValue(share, { total: 10, count: 0 })).toBeNull();
    expect(getFieldValue(share, { total: 0, count: 0 })).toBeNull();
    expect(getFieldValue(calculated("[a] * [a]"), { a: "1e200" })).toBeNull();
  });

  test("rounds an integer field to a whole number and never shows a negative zero", () => {
    expect(
      getFieldValue(calculated("[a] / [b]", "integer"), { a: 7, b: 2 }),
    ).toBe(4);
    expect(
      getFieldValue(calculated("[a] / [b]", "decimal"), { a: 7, b: 2 }),
    ).toBe(3.5);
    expect(
      Object.is(getFieldValue(calculated("-[a]"), { a: 0 }), 0),
    ).toBeTrue();
    expect(
      Object.is(
        getFieldValue(calculated("[a] / [b]", "integer"), { a: -1, b: 4 }),
        0,
      ),
    ).toBeTrue();
  });

  test("rounds an integer half away from zero, as Postgres does", () => {
    const half = calculated("[a] / 2", "integer");
    expect(getFieldValue(half, { a: 5 })).toBe(3);
    expect(getFieldValue(half, { a: -5 })).toBe(-3);
    expect(
      getFieldValue(calculated("[a] * 100", "integer"), { a: "0.285" }),
    ).toBe(29);
  });

  test("keeps no float noise and no infinity, whatever the expression's shape", () => {
    expect(getFieldValue(calculated("[a] * 3", "decimal"), { a: "0.1" })).toBe(
      0.3,
    );
    expect(getFieldValue(calculated("-[a]"), { a: "1e400" })).toBeNull();
    expect(getFieldValue(calculated("[a]"), { a: "1e400" })).toBeNull();
  });

  test("follows the row it is given, so a drafted row shows its drafted result", () => {
    const value = calculated("[price] * [stock]");
    const loaded = { price: 2, stock: 10 };
    expect(getFieldValue(value, loaded)).toBe(20);
    expect(getFieldValue(value, { ...loaded, stock: 3 })).toBe(6);
  });
});
