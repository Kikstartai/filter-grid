import {
  formatValue,
  type FieldOption,
  type IndexDef,
} from "@kikstart/query-grid";
import type { PostgresGridDef } from "@kikstart/query-grid-postgres";
import type { FieldDef, GridDef } from "@kikstart/query-grid-react/components";

import {
  ORDER_ASSIGNEES,
  ORDER_CHANNELS,
  ORDER_PRIORITIES,
  ORDER_REGIONS,
  ORDER_STATUSES,
  type WeightedOption,
} from "./orders-reference";

export const ORDERS_API = "/api/orders";
export const ORDERS_LANE_FIELD = "status_code";
export const ORDER_FACET_FIELDS = [ORDERS_LANE_FIELD];
export const ORDER_BAR_FIELDS = [
  "status_code",
  "customer_id",
  "region",
  "channel",
  "assignee",
  "created_at",
  "total",
  "customer_name",
  "note",
];

function toOptions(options: WeightedOption[]): FieldOption[] {
  return options.map(({ value, label }) => ({ value, label }));
}

const ORDER_STATUS_FIELD: FieldDef = {
  key: ORDERS_LANE_FIELD,
  label: "Status",
  type: "enum",
  options: toOptions(ORDER_STATUSES),
  width: 120,
  cell: (value) => (
    <span className="order-status" data-value={value ?? ""}>
      {formatValue(ORDER_STATUS_FIELD, value)}
    </span>
  ),
};

const ORDER_FIELDS: FieldDef[] = [
  {
    key: "order_number",
    label: "Order",
    type: "integer",
    grouping: false,
    width: 110,
    pinned: true,
  },
  {
    key: "created_at",
    label: "Created",
    type: "datetime",
    width: 170,
  },
  ORDER_STATUS_FIELD,
  {
    key: "customer_name",
    label: "Customer",
    type: "text",
    width: 200,
  },
  {
    key: "total",
    label: "Total",
    type: "money",
    currency: "ZAR",
    width: 120,
  },
  {
    key: "region",
    label: "Region",
    type: "enum",
    options: toOptions(ORDER_REGIONS),
    width: 150,
  },
  {
    key: "channel",
    label: "Channel",
    type: "enum",
    options: toOptions(ORDER_CHANNELS),
    width: 120,
  },
  {
    key: "item_count",
    label: "Items",
    type: "integer",
    width: 80,
  },
  {
    key: "currency",
    label: "Currency",
    type: "text",
    width: 90,
  },
  {
    key: "priority",
    label: "Priority",
    type: "enum",
    options: toOptions(ORDER_PRIORITIES),
    width: 100,
  },
  {
    key: "assignee",
    label: "Assignee",
    type: "enum",
    nullable: true,
    options: toOptions(ORDER_ASSIGNEES),
    width: 150,
  },
  {
    key: "paid_at",
    label: "Paid",
    type: "datetime",
    nullable: true,
    width: 170,
  },
  {
    key: "shipped_at",
    label: "Shipped",
    type: "datetime",
    nullable: true,
    width: 170,
  },
  {
    key: "note",
    label: "Note",
    type: "text",
    nullable: true,
    width: 260,
    wrap: true,
  },
  {
    key: "updated_at",
    label: "Updated",
    type: "datetime",
    width: 170,
  },
  {
    key: "customer_id",
    label: "Customer account",
    type: "id",
    lookup: { labelField: "customer_name" },
    width: 300,
    hidden: true,
  },
  {
    key: "id",
    label: "ID",
    type: "id",
    width: 300,
    hidden: true,
  },
];

const ORDER_INDEXES: IndexDef[] = [
  { filter: [], sort: ["created_at"] },
  { filter: [], sort: ["total"] },
  { filter: ["status_code"], sort: ["created_at"] },
  { filter: ["status_code"], sort: ["total"] },
  { filter: ["customer_id"], sort: ["created_at"] },
  { filter: ["region"], sort: ["created_at"] },
  { filter: ["channel"], sort: ["created_at"] },
  { filter: ["assignee"], sort: ["created_at"] },
  { filter: ["status_code", "region"], sort: ["created_at"] },
  { filter: ["status_code", "channel"], sort: ["created_at"] },
  { filter: [], sort: ["item_count", "total"] },
  { text: "customer_name" },
];

export const ORDERS_GRID_DEF = {
  id: "orders",
  table: "orders",
  fields: ORDER_FIELDS,
  indexes: ORDER_INDEXES,
  defaultSort: [{ field: "created_at", direction: "desc" }],
  aggregateBy: [ORDERS_LANE_FIELD, "channel"],
  aggregateTable: "order_status_channel_counts",
  laneField: ORDERS_LANE_FIELD,
  totalFields: ["total", "item_count"],
  searchFields: ["customer_name", "order_number"],
} satisfies GridDef & PostgresGridDef;
