"use client";

import type { GridCardProps } from "@kikstart/filter-grid-react/ui";

import {
  CardFlag,
  CardPair,
  CardPerson,
  CardText,
  useCardLabel,
} from "@/lib/demo-card";

import { OrderStatus } from "../orders-cells";
import { ORDERS_LANE_FIELD } from "../orders-grid-def";

export function OrderCard({ row, title }: GridCardProps) {
  return (
    <div className="demo-card" data-order-card={String(row.id)}>
      <div className="demo-card-head">
        <span className="demo-card-eyebrow">
          <bdi>{useCardLabel("order_number")}</bdi> {title}
        </span>
        <CardFlag field="priority" row={row} when="high" />
        <span className="demo-card-pill">
          <OrderStatus value={row[ORDERS_LANE_FIELD] ?? null} />
        </span>
      </div>
      <div className="demo-card-main">
        <span className="demo-card-primary">
          <CardText field="customer_name" row={row} />
        </span>
        <strong className="demo-card-figure" data-card-figure>
          <CardText field="total" row={row} />
        </strong>
      </div>
      <div className="demo-card-sub">
        <span className="demo-card-dots">
          <CardText field="region" row={row} />
          <CardText field="channel" row={row} />
        </span>
        <CardPair field="item_count" row={row} />
      </div>
      <div className="demo-card-foot">
        <CardPair field="created_at" row={row} />
        <CardPerson field="assignee_name" row={row} />
      </div>
    </div>
  );
}
