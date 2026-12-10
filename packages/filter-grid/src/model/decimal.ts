export interface Decimal {
  coefficient: bigint;
  scale: number;
}

const DECIMAL_TEXT = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d{1,4}))?$/i;

export const ZERO: Decimal = { coefficient: 0n, scale: 0 };

function power(digits: number): bigint {
  return 10n ** BigInt(digits);
}

function absolute(value: bigint): bigint {
  return value < 0n ? -value : value;
}

export function parseDecimal(text: string): Decimal | null {
  const match = DECIMAL_TEXT.exec(text.trim());
  if (!match) {
    return null;
  }
  const [, sign, whole, fraction = "", exponent = "0"] = match;
  if (whole === "" && fraction === "") {
    return null;
  }
  const digits = BigInt(`${whole}${fraction}` || "0");
  const scale = fraction.length - Number(exponent);
  const coefficient = sign === "-" ? -digits : digits;
  return scale >= 0
    ? { coefficient, scale }
    : { coefficient: coefficient * power(-scale), scale: 0 };
}

export function toDecimal(value: unknown): Decimal | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? parseDecimal(String(value)) : null;
  }
  return typeof value === "string" ? parseDecimal(value) : null;
}

function align(a: Decimal, b: Decimal): [bigint, bigint, number] {
  const scale = Math.max(a.scale, b.scale);
  return [
    a.coefficient * power(scale - a.scale),
    b.coefficient * power(scale - b.scale),
    scale,
  ];
}

export function compareDecimal(a: Decimal, b: Decimal): number {
  const [left, right] = align(a, b);
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}

export function addDecimal(a: Decimal, b: Decimal): Decimal {
  const [left, right, scale] = align(a, b);
  return { coefficient: left + right, scale };
}

export function halveDecimal(value: Decimal): Decimal {
  return { coefficient: value.coefficient * 5n, scale: value.scale + 1 };
}

export function formatDecimal(value: Decimal): string {
  const negative = value.coefficient < 0n;
  const digits = absolute(value.coefficient)
    .toString()
    .padStart(value.scale + 1, "0");
  const whole = digits.slice(0, digits.length - value.scale);
  const fraction = digits.slice(digits.length - value.scale).replace(/0+$/, "");
  const text = fraction === "" ? whole : `${whole}.${fraction}`;
  return negative && text !== "0" ? `-${text}` : text;
}

export function toDecimalNumber(value: Decimal): number {
  return Number(formatDecimal(value));
}

export type DecimalSums = Record<string, Decimal>;

export function toSumNumbers(sums: DecimalSums): Record<string, number> {
  return Object.fromEntries(
    Object.entries(sums).map(([field, sum]) => [field, toDecimalNumber(sum)]),
  );
}

// Half away from zero, as every source rounds a decimal.
function roundToScale(value: Decimal, scale: number): Decimal {
  if (scale >= value.scale) {
    return value;
  }
  const divisor = power(value.scale - scale);
  const magnitude = absolute(value.coefficient);
  const rounded = (magnitude + divisor / 2n) / divisor;
  const coefficient = value.coefficient < 0n ? -rounded : rounded;
  return scale >= 0
    ? { coefficient, scale }
    : { coefficient: coefficient * power(-scale), scale: 0 };
}

function floorTowardNegative(value: Decimal): bigint {
  const divisor = power(value.scale);
  const quotient = value.coefficient / divisor;
  return value.coefficient < 0n && quotient * divisor !== value.coefficient
    ? quotient - 1n
    : quotient;
}

export function floorDecimal(value: Decimal): Decimal {
  return { coefficient: floorTowardNegative(value), scale: 0 };
}

export function ceilDecimal(value: Decimal): Decimal {
  const negated = { coefficient: -value.coefficient, scale: value.scale };
  return { coefficient: -floorTowardNegative(negated), scale: 0 };
}

// The power of ten of the first significant digit, which is floor(log10(|value|)) computed exactly.
function leadingPower(value: Decimal): number {
  return absolute(value.coefficient).toString().length - 1 - value.scale;
}

export function roundSignificant(value: Decimal, digits: number): Decimal {
  if (value.coefficient === 0n) {
    return ZERO;
  }
  return roundToScale(value, digits - 1 - leadingPower(value));
}

export function decimalOf(whole: number): Decimal {
  return { coefficient: BigInt(whole), scale: 0 };
}

// A quotient truncated to a fixed number of decimal places, which a SQL source reproduces exactly with an integer division and a multiplication.
export function divideTruncated(
  dividend: bigint,
  divisor: bigint,
  scale: number,
): Decimal {
  return { coefficient: (dividend * power(scale)) / divisor, scale };
}
