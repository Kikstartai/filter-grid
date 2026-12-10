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

interface SymbolToken {
  type: "symbol";
  symbol: string;
}

type Token = NumberNode | FieldNode | SymbolToken;

function tokenize(text: string): Token[] | null {
  const source = text.trim();
  const tokens: Token[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < source.length) {
    const match = TOKEN.exec(source);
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

export function parseExpression(text: string): ExpressionNode | null {
  const tokens = tokenize(text);
  return tokens ? new Parser(tokens).parse() : null;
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
      return apply(node.op, left, right);
    }
  }
}
