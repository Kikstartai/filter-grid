export const PAGE_LIMIT_MAX = 1000;

export interface Limits {
  pageLimit: number;
  countCap: number;
  exportLimit: number;
  editLimit: number;
}

export interface SourceLimits extends Limits {
  editable?: string[];
}

export const DEFAULT_LIMITS: Limits = {
  pageLimit: 200,
  countCap: 10_000,
  exportLimit: 50_000,
  editLimit: 500,
};

const LIMIT_KEYS = Object.keys(DEFAULT_LIMITS) as (keyof Limits)[];

export function resolveLimits(given: Partial<Limits> = {}): Limits {
  const limits = { ...DEFAULT_LIMITS };
  for (const key of LIMIT_KEYS) {
    const value = given[key];
    if (value === undefined) {
      continue;
    }
    const least = key === "exportLimit" ? 0 : 1;
    if (!Number.isInteger(value) || value < least) {
      throw new Error(`limit ${key} must be a positive integer`);
    }
    limits[key] = value;
  }
  if (limits.pageLimit > PAGE_LIMIT_MAX) {
    throw new Error(`limit pageLimit is at most ${PAGE_LIMIT_MAX}`);
  }
  return limits;
}
