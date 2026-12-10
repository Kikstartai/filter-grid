const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

// Date.UTC reads a year below 100 as 19xx, so the year is set on its own.
function toUtcDay(year: number, month: number, date: number): number {
  const at = new Date(0);
  at.setUTCFullYear(year, month - 1, date);
  return at.getTime();
}

const formats = new Map<string, Intl.DateTimeFormat>();

function getFormat(timeZone: string): Intl.DateTimeFormat {
  const known = formats.get(timeZone);
  if (known) {
    return known;
  }
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  formats.set(timeZone, format);
  return format;
}

interface WallTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function readWallTime(at: number, timeZone: string): WallTime {
  const parts = getFormat(timeZone).formatToParts(new Date(at));
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  return {
    year: read("year"),
    month: read("month"),
    day: read("day"),
    hour: read("hour"),
    minute: read("minute"),
    second: read("second"),
  };
}

function readOffsetMinutes(at: number, timeZone: string): number {
  const wall = readWallTime(at, timeZone);
  const asUtc =
    toUtcDay(wall.year, wall.month, wall.day) +
    ((wall.hour * 60 + wall.minute) * 60 + wall.second) * 1000;
  return Math.round((asUtc - Math.floor(at / 1000) * 1000) / MINUTE_MS);
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function formatOffset(minutes: number): string {
  const sign = minutes < 0 ? "-" : "+";
  const whole = Math.abs(minutes);
  return `${sign}${pad(Math.floor(whole / 60))}:${pad(whole % 60)}`;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    getFormat(timeZone);
    return true;
  } catch {
    return false;
  }
}

export function resolveTimeZone(timeZone?: string | null): string {
  if (timeZone && isValidTimeZone(timeZone)) {
    return timeZone;
  }
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export function isDay(value: string): boolean {
  return DAY_PATTERN.test(value) && !Number.isNaN(Date.parse(value));
}

export function getZoneDay(at: Date, timeZone: string): string {
  const wall = readWallTime(at.getTime(), timeZone);
  return formatDay(toUtcDay(wall.year, wall.month, wall.day));
}

export function getZoneMinute(at: Date, timeZone: string): string {
  const wall = readWallTime(at.getTime(), timeZone);
  const day = formatDay(toUtcDay(wall.year, wall.month, wall.day));
  return `${day} ${pad(wall.hour)}:${pad(wall.minute)}`;
}

function parseDay(day: string): number {
  const [year, month, date] = day.split("-").map(Number);
  return toUtcDay(year, month, date);
}

function formatDay(at: number): string {
  const date = new Date(at);
  const year = String(date.getUTCFullYear()).padStart(4, "0");
  return `${year}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

export function addDays(day: string, days: number): string {
  return formatDay(parseDay(day) + days * DAY_MS);
}

export function addMonths(day: string, months: number): string {
  const at = new Date(parseDay(day));
  return formatDay(
    toUtcDay(
      at.getUTCFullYear(),
      at.getUTCMonth() + 1 + months,
      at.getUTCDate(),
    ),
  );
}

// A wall time a zone skips takes the offset from before the change, as a database reads it, so it lands just after the gap and never before it.
function resolveWallOffset(wall: number, timeZone: string): number {
  const first = readOffsetMinutes(wall, timeZone);
  const offset = readOffsetMinutes(wall - first * MINUTE_MS, timeZone);
  if (
    offset === first ||
    readOffsetMinutes(wall - offset * MINUTE_MS, timeZone) === offset
  ) {
    return offset;
  }
  return Math.min(first, offset);
}

export function toZoneTime(
  day: string,
  time: string,
  timeZone: string,
): string {
  const [clock, fraction] = time.split(".");
  const [hour = 0, minute = 0, second = 0] = clock.split(":").map(Number);
  const wall = parseDay(day) + ((hour * 60 + minute) * 60 + second) * 1000;
  const offset = resolveWallOffset(wall, timeZone);
  const stamp = [hour, minute, second].map(pad).join(":");
  const part = fraction === undefined ? "" : `.${fraction}`;
  return `${day}T${stamp}${part}${formatOffset(offset)}`;
}

export function toZoneStart(day: string, timeZone: string): string {
  return toZoneTime(day, "00:00:00", timeZone);
}
