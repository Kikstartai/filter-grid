const INSTANT_PARTS =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?)?(Z|[+-]\d{2}(?::?\d{2})?)?$/i;
const MICROS_PER_SECOND = 1_000_000n;
const MICRO_DIGITS = 6;

interface InstantParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  fraction: string;
  offset: string | null;
  timed: boolean;
}

function readParts(text: string): InstantParts | null {
  const match = INSTANT_PARTS.exec(text.trim());
  if (!match) {
    return null;
  }
  const [, year, month, day, hour, minute, second, fraction, offset] = match;
  return {
    year: Number(year),
    month: Number(month),
    day: Number(day),
    hour: Number(hour ?? 0),
    minute: Number(minute ?? 0),
    second: Number(second ?? 0),
    fraction: fraction ?? "",
    offset: offset ?? null,
    timed: hour !== undefined,
  };
}

function readOffsetMinutes(offset: string | null): number {
  if (offset === null || offset.toUpperCase() === "Z") {
    return 0;
  }
  const digits = offset.slice(1).replace(":", "");
  const minutes =
    Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2) || 0);
  return offset.startsWith("-") ? -minutes : minutes;
}

// An instant keeps microseconds, a finer fraction rounded half to even, as every source stores it.
function readMicros(fraction: string): bigint {
  const kept = BigInt(
    fraction.slice(0, MICRO_DIGITS).padEnd(MICRO_DIGITS, "0"),
  );
  const rest = fraction.slice(MICRO_DIGITS);
  if (rest === "" || /^0+$/.test(rest)) {
    return kept;
  }
  const half = `5${"0".repeat(rest.length - 1)}`;
  if (rest > half || (rest === half && kept % 2n === 1n)) {
    return kept + 1n;
  }
  return kept;
}

function toUtcMillis(parts: InstantParts): number | null {
  const at = new Date(0);
  at.setUTCFullYear(parts.year, parts.month - 1, parts.day);
  at.setUTCHours(parts.hour, parts.minute, parts.second, 0);
  const valid =
    at.getUTCFullYear() === parts.year &&
    at.getUTCMonth() === parts.month - 1 &&
    at.getUTCDate() === parts.day &&
    parts.hour < 24 &&
    parts.minute < 60 &&
    parts.second < 60;
  return valid ? at.getTime() : null;
}

// Microseconds since the epoch; a wall time with no offset reads as UTC here, so a filter's must be given its zone first (withLiteralFilters does).
export function parseInstant(text: string): bigint | null {
  const parts = readParts(text);
  if (!parts) {
    return null;
  }
  const millis = toUtcMillis(parts);
  if (millis === null) {
    return null;
  }
  const offset = BigInt(readOffsetMinutes(parts.offset)) * 60n;
  return (
    (BigInt(millis / 1000) - offset) * MICROS_PER_SECOND +
    readMicros(parts.fraction)
  );
}

export function isWallTime(text: string): boolean {
  const parts = readParts(text);
  return parts !== null && parts.timed && parts.offset === null;
}

export interface WallTime {
  day: string;
  time: string;
}

export function readWallTime(text: string): WallTime | null {
  const parts = readParts(text);
  if (!parts || !parts.timed || parts.offset !== null) {
    return null;
  }
  const trimmed = text.trim();
  return { day: trimmed.slice(0, 10), time: trimmed.slice(11) };
}

function pad(value: number, length = 2): string {
  return String(value).padStart(length, "0");
}

export function formatInstant(micros: bigint): string {
  const seconds = micros / MICROS_PER_SECOND;
  let rest = micros % MICROS_PER_SECOND;
  let whole = seconds;
  if (rest < 0n) {
    rest += MICROS_PER_SECOND;
    whole -= 1n;
  }
  const at = new Date(Number(whole) * 1000);
  const day = `${pad(at.getUTCFullYear(), 4)}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())}`;
  const time = `${pad(at.getUTCHours())}:${pad(at.getUTCMinutes())}:${pad(at.getUTCSeconds())}`;
  const fraction = rest
    .toString()
    .padStart(MICRO_DIGITS, "0")
    .replace(/0+$/, "");
  return `${day}T${time}${fraction === "" ? "" : `.${fraction}`}Z`;
}
