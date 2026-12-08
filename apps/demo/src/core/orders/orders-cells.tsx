import { formatValue, type GridValue } from "@kikstart/filter-grid";
import { useValueFormat } from "@kikstart/filter-grid-react";
import type { GridCells } from "@kikstart/filter-grid-react/ui";

import { ORDER_STATUS_FIELD, ORDERS_LANE_FIELD } from "./orders-grid-def";

interface OrderStatusProps {
  value: GridValue;
}

export function OrderStatus({ value }: OrderStatusProps) {
  const view = useValueFormat();
  return (
    <span className="order-status" data-value={value ?? ""}>
      {formatValue(ORDER_STATUS_FIELD, value, view)}
    </span>
  );
}

export const ORDERS_CELLS: GridCells = {
  [ORDERS_LANE_FIELD]: (value) => <OrderStatus value={value} />,
  assignee: (value, row) => (
    <bdi>{String(row.assignee_name ?? value ?? "")}</bdi>
  ),
};
