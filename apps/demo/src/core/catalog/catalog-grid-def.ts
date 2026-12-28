import type { BaseGridDef, GridRow } from "@kikstart/filter-grid";

const CATEGORIES = [
  { value: "fruit", label: "Fruit" },
  { value: "vegetable", label: "Vegetable" },
  { value: "grain", label: "Grain" },
];

const NAMES = [
  "Apple",
  "Barley",
  "Carrot",
  "Date",
  "Endive",
  "Fig",
  "Garlic",
  "Hops",
  "Iceberg",
  "Jujube",
  "Kale",
  "Lime",
];

export const CATALOG_FORMAT = {
  locale: "en-US",
  currency: "USD",
  timeZone: "UTC",
};

export const CATALOG_GRID_DEF: BaseGridDef = {
  id: "catalog",
  viewTypes: ["table", "list", "cards"],
  defaultSort: [{ field: "name", direction: "asc" }],
  filters: ["category"],
  sorts: ["name", "category", "price", "stock"],
  fields: [
    { key: "name", label: "Name", type: "text", width: 220 },
    {
      key: "category",
      label: "Category",
      type: "enum",
      options: CATEGORIES,
      width: 140,
    },
    {
      key: "price",
      label: "Price",
      type: "money",
      currency: "USD",
      width: 120,
    },
    {
      key: "stock",
      label: "Stock",
      type: "integer",
      width: 100,
    },
    {
      key: "stock_value",
      label: "Stock value",
      type: "money",
      currency: "USD",
      expression: "[price] * [stock]",
      width: 130,
    },
    { key: "id", label: "ID", type: "id", hidden: true },
  ],
};

export function listCatalogRows(): GridRow[] {
  return Array.from({ length: 60 }, (_, index) => ({
    id: `00000000-0000-7000-8000-${String(index + 1).padStart(12, "0")}`,
    name: `${NAMES[index % NAMES.length]} ${Math.floor(index / NAMES.length) + 1}`,
    category: CATEGORIES[index % CATEGORIES.length].value,
    price: 250 + ((index * 137) % 900),
    stock: (index * 29) % 180,
  }));
}

export function getCatalogRow(id: string): GridRow | null {
  return listCatalogRows().find((row) => row.id === id) ?? null;
}

export function toCatalogHref(row: GridRow): string {
  return `/components/${encodeURIComponent(String(row.id))}`;
}
