import { readCellValue } from "./cell-value.ts";
import { toDecimalNumber } from "./decimal.ts";
import {
  evaluateExpression,
  parseExpression,
  type ExpressionNode,
} from "./expression.ts";
import {
  isCalculatedField,
  type BaseFieldDef,
  type CalculatedFieldDef,
  type GridRow,
  type GridValue,
} from "./grid-def.ts";

const parsed = new WeakMap<BaseFieldDef, ExpressionNode | null>();

function getFieldExpression(field: CalculatedFieldDef): ExpressionNode | null {
  if (!parsed.has(field)) {
    parsed.set(field, parseExpression(field.expression));
  }
  return parsed.get(field) ?? null;
}

// Every operand is a stored number field, which the def's check makes sure of, so each reads as a decimal whatever its own type.
const OPERAND: BaseFieldDef = { key: "", label: "", type: "decimal" };

function readOperand(cell: GridValue | undefined): number | null {
  const value = readCellValue(OPERAND, cell);
  return value !== null && typeof value === "object"
    ? toDecimalNumber(value)
    : null;
}

// Float noise is cleared before an integer rounds, so 0.285 × 100 rounds to 29, not 28.
export function getFieldValue(field: BaseFieldDef, row: GridRow): GridValue {
  if (!isCalculatedField(field)) {
    return row[field.key] ?? null;
  }
  const node = getFieldExpression(field);
  if (!node) {
    return null;
  }
  const value = evaluateExpression(node, (key) => readOperand(row[key]));
  if (value === null || !Number.isFinite(value)) {
    return null;
  }
  const clean = Number(value.toPrecision(15));
  const shown =
    field.type === "integer"
      ? Math.sign(clean) * Math.round(Math.abs(clean))
      : clean;
  return shown + 0;
}
