import { readCellValue } from "./cell-value.ts";
import { toDecimalNumber } from "./decimal.ts";
import {
  isCalculatedField,
  type BaseFieldDef,
  type GridRow,
  type GridValue,
} from "./grid-def.ts";

export type ExpressionOp = "+" | "-" | "*" | "/";

export interface NumberNode {
  type: "number";
  value: number;
}

export interface FieldNode {
  type: "field";
  key: string;
}

export interface NegateNode {
  type: "negate";
  operand: ExpressionNode;
}

export interface BinaryNode {
  type: "binary";
  op: ExpressionOp;
  left: ExpressionNode;
  right: ExpressionNode;
}

export type ExpressionNode = NumberNode | FieldNode | NegateNode | BinaryNode;

const TOKEN = /\s*(?:(\d+(?:\.\d+)?)|\[([a-z_][a-z0-9_]*)\]|([-+*/()]))/y;

type Token =
  | { type: "number"; value: number }
  | { type: "field"; key: string }
  | { type: "symbol"; symbol: string };

function tokenize(text: string): Token[] | null {
  const tokens: Token[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.length) {
    if (text.slice(TOKEN.lastIndex).trim() === "") {
      return tokens;
    }
    const match = TOKEN.exec(text);
    if (!match) {
      return null;
    }
    const [, number, key, symbol] = match;
    if (number !== undefined) {
      tokens.push({ type: "number", value: Number(number) });
    } else if (key !== undefined) {
      tokens.push({ type: "field", key });
    } else {
      tokens.push({ type: "symbol", symbol });
    }
  }
  return tokens;
}

class Parser {
  private at = 0;

  constructor(private readonly tokens: Token[]) {}

  parse(): ExpressionNode | null {
    const node = this.sum();
    return node && this.at === this.tokens.length ? node : null;
  }

  private take(symbols: string): string | null {
    const token = this.tokens[this.at];
    if (token?.type === "symbol" && symbols.includes(token.symbol)) {
      this.at += 1;
      return token.symbol;
    }
    return null;
  }

  private sum(): ExpressionNode | null {
    return this.chain("+-", () => this.product());
  }

  private product(): ExpressionNode | null {
    return this.chain("*/", () => this.unary());
  }

  private chain(
    symbols: string,
    operand: () => ExpressionNode | null,
  ): ExpressionNode | null {
    let left = operand();
    while (left) {
      const op = this.take(symbols);
      if (op === null) {
        return left;
      }
      const right = operand();
      left = right
        ? { type: "binary", op: op as ExpressionOp, left, right }
        : null;
    }
    return null;
  }

  private unary(): ExpressionNode | null {
    if (this.take("-")) {
      const operand = this.unary();
      return operand ? { type: "negate", operand } : null;
    }
    return this.atom();
  }

  private atom(): ExpressionNode | null {
    if (this.take("(")) {
      const inner = this.sum();
      return inner && this.take(")") ? inner : null;
    }
    const token = this.tokens[this.at];
    if (token?.type === "number" || token?.type === "field") {
      this.at += 1;
      return token;
    }
    return null;
  }
}

const parsed = new Map<string, ExpressionNode | null>();

// An expression is a field's plain data, so its tree is worked out once per text and every row reuses it.
export function parseExpression(text: string): ExpressionNode | null {
  if (!parsed.has(text)) {
    const tokens = tokenize(text);
    parsed.set(text, tokens ? new Parser(tokens).parse() : null);
  }
  return parsed.get(text) ?? null;
}

export function listExpressionFields(node: ExpressionNode): string[] {
  switch (node.type) {
    case "number":
      return [];
    case "field":
      return [node.key];
    case "negate":
      return listExpressionFields(node.operand);
    case "binary":
      return [
        ...listExpressionFields(node.left),
        ...listExpressionFields(node.right),
      ];
  }
}

function apply(op: ExpressionOp, left: number, right: number): number {
  switch (op) {
    case "+":
      return left + right;
    case "-":
      return left - right;
    case "*":
      return left * right;
    case "/":
      return left / right;
  }
}

export function evaluateExpression(
  node: ExpressionNode,
  read: (key: string) => number | null,
): number | null {
  switch (node.type) {
    case "number":
      return node.value;
    case "field":
      return read(node.key);
    case "negate": {
      const operand = evaluateExpression(node.operand, read);
      return operand === null ? null : -operand;
    }
    case "binary": {
      const left = evaluateExpression(node.left, read);
      const right = evaluateExpression(node.right, read);
      if (left === null || right === null) {
        return null;
      }
      const value = apply(node.op, left, right);
      return Number.isFinite(value) ? value : null;
    }
  }
}

// Every operand is a stored number field, which the def's check makes sure of, so each reads as the decimal its text holds.
const OPERAND: BaseFieldDef = { key: "", label: "", type: "decimal" };

function readOperand(cell: GridValue | undefined): number | null {
  const value = readCellValue(OPERAND, cell);
  return value !== null && typeof value === "object"
    ? toDecimalNumber(value)
    : null;
}

// A calculated field's value is worked out from the stored fields of the same row; a blank operand, a division by zero or a result too large to hold is no value, and adding 0 turns a negative zero into the zero a reader expects.
export function getFieldValue(field: BaseFieldDef, row: GridRow): GridValue {
  if (!isCalculatedField(field)) {
    return row[field.key] ?? null;
  }
  const node = parseExpression(field.expression);
  if (!node) {
    return null;
  }
  const value = evaluateExpression(node, (key) => readOperand(row[key]));
  if (value === null) {
    return null;
  }
  return (field.type === "integer" ? Math.round(value) : value) + 0;
}
