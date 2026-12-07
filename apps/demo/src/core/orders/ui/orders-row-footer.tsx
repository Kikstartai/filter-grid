"use client";

import Link from "next/link";

import { defaultQuery, encodeQuery, type GridRow } from "@kikstart/filter-grid";

import { ORDERS_GRID_DEF } from "../orders-grid-def";

interface OrdersRowFooterProps {
  row: GridRow;
}

export function OrdersRowFooter({ row }: OrdersRowFooterProps) {
  const params = encodeQuery(ORDERS_GRID_DEF, {
    ...defaultQuery(ORDERS_GRID_DEF),
    filters: [
      { field: "customer_id", op: "in", values: [String(row.customer_id)] },
    ],
  });
  return (
    <Link className="row-panel-link" href={`?${params}`} data-customer-orders>
      All orders from {String(row.customer_name)}
    </Link>
  );
}
