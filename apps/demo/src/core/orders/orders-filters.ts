import type { FilterDef, SortDef } from "@kikstart/filter-grid";

export const ORDER_FILTERS: FilterDef[] = [
  { name: "status_code", type: "choice", label: "Status" },
  {
    name: "customer_id",
    type: "choice",
    label: "Customer",
    control: "combobox",
  },
  { name: "region", type: "choice", label: "Region" },
  { name: "channel", type: "choice", label: "Channel" },
  { name: "assignee", type: "choice", label: "Assignee" },
  { name: "created_at", type: "date", label: "Created" },
  { name: "total", type: "number", label: "Total" },
  { name: "customer_name", type: "text", label: "Customer name" },
  { name: "note", type: "text", label: "Note" },
  { name: "item_count", type: "number", label: "Items", initialHidden: true },
];

export const ORDER_SHOWN_FILTERS = ORDER_FILTERS.filter(
  (filter) => !filter.initialHidden,
).map((filter) => filter.name);

export const ORDER_SORTS: SortDef[] = [
  { name: "created_at", label: "Created", type: "date" },
  { name: "total", label: "Total", type: "number" },
  { name: "item_count", label: "Items", type: "number" },
];
