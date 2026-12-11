import { expect } from "@playwright/test";
import type { GridRow, PageResult } from "@kikstart/filter-grid";

import { callGrid } from "../db/grid-call";
import { ORDERS_SERVER_DEF } from "../src/core/orders/orders-server-def";
import { getSqlExecutor } from "../src/lib/pg-executor";

export const ORDERS_ROWS_PATH = "/api/orders/rows";

// The browser reads the orders through the demo's GET routes; a test checks it against the SQL reads on the same table, on a pool with a longer timeout.
async function call(path: string): Promise<unknown> {
  const answer = await callGrid(
    ORDERS_SERVER_DEF,
    getSqlExecutor(30_000),
    path,
    Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
  expect(answer, path).toMatchObject({ ok: true });
  return answer.ok ? answer.value : null;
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
