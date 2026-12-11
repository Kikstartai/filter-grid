import { expect } from "@playwright/test";
import type { GridRow, PageResult } from "@kikstart/filter-grid";

import { drizzle } from "drizzle-orm/node-postgres";

import { callGrid } from "../db/grid-call";
import { ORDERS_GRID_DEF } from "../src/core/orders/orders-grid-def";
import { createDemoPool } from "../src/lib/db/pool";
import { orders } from "../src/lib/db/schema";

export const ORDERS_ROWS_PATH = "/api/orders/rows";

let oracle: ReturnType<typeof drizzle> | null = null;

// The browser reads the orders through the demo's GET routes; a test checks it against the Drizzle reads on the same table, on a pool with a longer timeout.
async function call(path: string): Promise<unknown> {
  oracle ??= drizzle({
    client: createDemoPool(process.env.FILTER_GRID_DATABASE_URL, 30_000),
  });
  const answer = await callGrid(
    oracle,
    orders,
    ORDERS_GRID_DEF,
    path,
    Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
  expect(answer, path).toMatchObject({ ok: true });
  return answer.ok ? answer.value : null;
}

export interface SentRequest {
  filters: { field: string; op: string; [key: string]: unknown }[];
  sort: { field: string; direction: string }[];
  group: string[];
  cursor: string | null;
  limit: number;
  field?: string;
  search?: { query?: string; values?: string[] };
}

// The browser sends each grid read as one JSON value in the request parameter.
export function readSentRequest(url: string): SentRequest | null {
  const sent = new URL(url).searchParams.get("request");
  return sent === null ? null : (JSON.parse(sent) as SentRequest);
}

export function isOrdersRead(url: string): boolean {
  return new URL(url).pathname.startsWith("/api/orders/");
}

// The application refuses with a raised code and its params as the detail, which is how the demo's move functions answer too.
export function toRaisedRefusal(code: string, params: object): string {
  return JSON.stringify({
    code: "P0001",
    message: code,
    details: JSON.stringify(params),
    hint: null,
  });
}

export async function apiCount(query: string): Promise<number> {
  return (await call(`/count?${query}`)) as number;
}

export async function apiRows(query: string): Promise<GridRow[]> {
  return ((await call(`?${query}`)) as PageResult).rows;
}

export async function apiGroups(
  query: string,
): Promise<{ value: string; count: number }[]> {
  return (
    (await call(`/groups?${query}`)) as {
      groups: { value: string; count: number }[];
    }
  ).groups;
}
