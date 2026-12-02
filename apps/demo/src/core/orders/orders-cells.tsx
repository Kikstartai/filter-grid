import { formatValue } from "@kikstart/query-grid";
import type { GridCells } from "@kikstart/query-grid-react/ui";

import { ORDER_STATUS_FIELD, ORDERS_LANE_FIELD } from "./orders-grid-def";

export const ORDERS_CELLS: GridCells = {
  [ORDERS_LANE_FIELD]: (value) => (
    <span className="order-status" data-value={value ?? ""}>
      {formatValue(ORDER_STATUS_FIELD, value)}
    </span>
  ),
};
