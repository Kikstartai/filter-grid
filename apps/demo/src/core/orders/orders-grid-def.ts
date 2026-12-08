import type {
  BaseFieldDef,
  BaseGridDef,
  FieldOption,
} from "@kikstart/filter-grid";

import {
  ORDER_ASSIGNEES,
  ORDER_CHANNELS,
  ORDER_PRIORITIES,
  ORDER_REGIONS,
  ORDER_STATUSES,
  type WeightedOption,
} from "./orders-reference";

export const ORDERS_RELATION = "orders_grid";
export const ORDERS_LANE_FIELD = "status_code";
export const ORDERS_LANES = { relation: "order_statuses", value: "code" };
export const ORDERS_MOVE_FUNCTION = "move_orders";
export const ORDERS_EDIT_FUNCTION = "edit_orders";
export const ORDERS_EDITABLE_FIELDS = [
  "status_code",
  "priority",
  "assignee",
  "item_count",
  "note",
];
export const ORDERS_TRANSITIONS = {
  relation: "order_status_transitions",
  from: "from_code",
  to: "to_code",
};
export const ORDER_FACET_FIELDS = [ORDERS_LANE_FIELD];

function toOptions(options: WeightedOption[]): FieldOption[] {
  return options.map(({ value, label }) => ({ value, label }));
}

export const ORDER_STATUS_FIELD: BaseFieldDef = {
  key: ORDERS_LANE_FIELD,
  label: "Status",
  type: "enum",
  options: toOptions(ORDER_STATUSES),
  width: 120,
};

// A column sorts or filters only where the demo's indexes answer it, so its header offers nothing that would scan every order.
const ORDER_FIELDS: BaseFieldDef[] = [
  {
    key: "order_number",
    label: "Order",
    type: "integer",
    digitGrouping: false,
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
    width: 144,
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

export const ORDERS_GRID_DEF = {
  id: "orders",
  fields: ORDER_FIELDS,
  sorts: ["created_at", "total", "item_count"],
  groups: [
    ORDERS_LANE_FIELD,
    "region",
    "channel",
    "priority",
    "assignee",
    "customer_id",
  ],
  filters: [
    ORDERS_LANE_FIELD,
    { field: "customer_id", label: "Customer", control: "combobox" },
    "region",
    "channel",
    "assignee",
    "created_at",
    "total",
    { field: "customer_name", label: "Customer name" },
    "note",
    { field: "item_count", parked: true },
  ],
  defaultSort: [{ field: "created_at", direction: "desc" }],
  laneField: ORDERS_LANE_FIELD,
  reorderField: "rank",
  totalFields: ["total", "item_count"],
  searchFields: ["customer_name", "order_number"],
  views: [
    {
      id: "unassigned",
      label: "Unassigned",
      filters: [{ field: "assignee", op: "blank" }],
    },
    {
      id: "large",
      label: "Large orders",
      filters: [{ field: "total", op: "gte", value: "50000" }],
      sort: [{ field: "total", direction: "desc" }],
    },
  ],
  panel: [
    {
      fields: [
        ORDERS_LANE_FIELD,
        "created_at",
        "total",
        "item_count",
        "channel",
        "priority",
        "assignee",
        "paid_at",
        "shipped_at",
        "note",
      ],
    },
    { label: "Customer", fields: ["customer_name", "region"] },
  ],
} satisfies BaseGridDef;
