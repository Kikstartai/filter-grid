export const ORDERS_TRANSITIONS = {
  table: "order_status_transitions",
  from: "from_code",
  to: "to_code",
};

export const ORDERS_LANES = {
  table: "order_statuses",
  value: "code",
  transitions: ORDERS_TRANSITIONS,
};

export const ORDERS_LOOKUPS = {
  customer_id: { table: "order_customers", value: "value", label: "label" },
  assignee: { table: "order_assignees", value: "value", label: "label" },
};
