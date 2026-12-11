import {
  bigint,
  boolean,
  date,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

// The tables the demo's grids read, each column named by its field key; the SQL that creates them is in db/migrations, and a text column a grid sorts by is declared there COLLATE pg_c_utf8, the code-point order every source sorts by.
function instant(name: string) {
  return timestamp(name, { withTimezone: true, mode: "string" });
}

export const orders = pgTable("orders", {
  id: uuid("id").primaryKey(),
  order_number: bigint("order_number", { mode: "number" }).notNull(),
  created_at: instant("created_at").notNull(),
  updated_at: instant("updated_at").notNull(),
  status_code: text("status_code").notNull(),
  customer_id: uuid("customer_id").notNull(),
  customer_name: text("customer_name").notNull(),
  region: text("region").notNull(),
  channel: text("channel").notNull(),
  priority: text("priority").notNull(),
  currency: text("currency").notNull(),
  total: bigint("total", { mode: "number" }).notNull(),
  item_count: integer("item_count").notNull(),
  paid_at: instant("paid_at"),
  shipped_at: instant("shipped_at"),
  note: text("note"),
  assignee: text("assignee"),
  assignee_name: text("assignee_name"),
  rank: numeric("rank", { mode: "number" }).notNull(),
});

export const conformance = pgTable("fg_conformance", {
  id: bigint("id", { mode: "number" }).primaryKey(),
  name: text("name").notNull(),
  note: text("note"),
  status: text("status").notNull(),
  tag: text("tag"),
  qty: bigint("qty", { mode: "number" }),
  amount: bigint("amount", { mode: "number" }).notNull(),
  day: date("day", { mode: "string" }),
  at: instant("at").notNull(),
  labels: text("labels").array(),
  ref: uuid("ref"),
  weight: numeric("weight"),
  rank: numeric("rank", { mode: "number" }),
});

export const orderCustomers = pgTable("order_customers", {
  value: uuid("value").notNull(),
  label: text("label").notNull(),
});

export const orderAssignees = pgTable("order_assignees", {
  value: text("value").notNull(),
  label: text("label").notNull(),
});

export const orderStatusTransitions = pgTable("order_status_transitions", {
  from: text("from_code").notNull(),
  to: text("to_code").notNull(),
});

export const catalogProducts = pgTable("catalog_products", {
  id: integer("id").primaryKey(),
  name: text("name").notNull(),
  category: text("category").notNull(),
  price: bigint("price", { mode: "number" }).notNull(),
  stock: integer("stock").notNull(),
  in_stock: boolean("in_stock").notNull(),
  added_on: date("added_on", { mode: "string" }).notNull(),
});

export const conformanceTransitions = pgTable("fg_conformance_transitions", {
  from: text("from_status").notNull(),
  to: text("to_status").notNull(),
});

export const conformanceGroups = pgTable("fg_conformance_groups", {
  id: bigint("id", { mode: "number" }).primaryKey(),
  size: bigint("size", { mode: "number" }).notNull(),
  amount: bigint("amount", { mode: "number" }).notNull(),
});
