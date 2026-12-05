import { expect } from "@playwright/test";
import type { GridRow, PageResult } from "@kikstart/filter-grid";
import type { SqlGridDef } from "@kikstart/filter-grid-sql";

import { callGrid } from "../db/grid-call";
import { ORDERS_RELATION } from "../src/core/orders/orders-grid-def";
import { ORDERS_SERVER_DEF } from "../src/core/orders/orders-server-def";
import { getSqlExecutor } from "../src/lib/pg-executor";

const keys = ORDERS_SERVER_DEF.fields.map((field) => field.key);
const texts = ORDERS_SERVER_DEF.fields
  .filter((field) => field.type === "text")
  .map((field) => ({ text: field.key }));

// The browser reads the orders from the Data API; a test checks it against the SQL source on the same table, without the route's index allowlist.
const ORACLE_DEF: SqlGridDef = {
  ...ORDERS_SERVER_DEF,
  indexes: [{ filter: keys, sort: keys }, ...texts],
  statementTimeoutMs: 30_000,
  pageLimit: 1000,
};

export const ORDERS_ROWS_PATH = `${new URL(process.env.NEXT_PUBLIC_FILTER_GRID_DATA_API_URL ?? "http://data.api/rest/v1").pathname}/${ORDERS_RELATION}`;

async function call(path: string): Promise<unknown> {
  const answer = await callGrid(
    ORACLE_DEF,
    getSqlExecutor(30_000),
    path,
    Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
  expect(answer, path).toMatchObject({ ok: true });
  return answer.ok ? answer.value : null;
}

export function isOrdersRead(url: string): boolean {
  return new URL(url).pathname === ORDERS_ROWS_PATH;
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

export async function apiCount(query: string, exact = false): Promise<number> {
  const result = (await call(`/count?${query}${exact ? "&exact=1" : ""}`)) as {
    count: number;
  };
  return result.count;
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
