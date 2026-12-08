"use client";

import {
  RowPanelField,
  type RowPanelBodyProps,
} from "@kikstart/filter-grid-react/ui";

import { CardDefProvider, CardText } from "@/lib/demo-card";
import { DemoPanelGroup } from "@/lib/demo-panel-group";

import { OrderStatus } from "../orders-cells";
import { ORDERS_GRID_DEF, ORDERS_LANE_FIELD } from "../orders-grid-def";

export function OrderPanelBody({ row }: RowPanelBodyProps) {
  return (
    <CardDefProvider def={ORDERS_GRID_DEF}>
      <div className="demo-panel-body">
        <div className="demo-panel-summary" data-order-summary>
          <span className="demo-panel-primary">
            <CardText field="customer_name" row={row} />
          </span>
          <span className="demo-card-pill">
            <OrderStatus value={row[ORDERS_LANE_FIELD] ?? null} />
          </span>
          <strong className="demo-card-figure" data-card-figure>
            <CardText field="total" row={row} />
          </strong>
        </div>
        <DemoPanelGroup label="Order">
          <RowPanelField field="created_at" />
          <RowPanelField field="item_count" />
          <RowPanelField field="channel" />
          <RowPanelField field="priority" />
          <RowPanelField field="assignee" />
        </DemoPanelGroup>
        <DemoPanelGroup label="Fulfilment">
          <RowPanelField field="paid_at" />
          <RowPanelField field="shipped_at" />
          <RowPanelField field="note" />
        </DemoPanelGroup>
        <DemoPanelGroup label="Customer">
          <RowPanelField field="customer_name" />
          <RowPanelField field="region" />
        </DemoPanelGroup>
      </div>
    </CardDefProvider>
  );
}
