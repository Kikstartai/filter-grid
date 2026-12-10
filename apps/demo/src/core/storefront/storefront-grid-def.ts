import type { BaseGridDef, FieldOption } from "@kikstart/filter-grid";
import type { GridPagination } from "@/lib/grid-query";

export const STOREFRONT_RELATION = "catalog_products";
export const STOREFRONT_PAGE_SIZE = 48;

const CATEGORIES: FieldOption[] = [
  { value: "lighting", label: "Lighting" },
  { value: "kitchen", label: "Kitchen" },
  { value: "furniture", label: "Furniture" },
  { value: "textiles", label: "Textiles" },
  { value: "decor", label: "Decor" },
];

export const STOREFRONT_GRID_DEF: BaseGridDef = {
  id: "storefront",
  sorts: ["name", "price"],
  fields: [
    { key: "name", label: "Product", type: "text" },
    {
      key: "category",
      label: "Category",
      type: "enum",
      options: CATEGORIES,
    },
    {
      key: "price",
      label: "Price",
      type: "money",
      currency: "ZAR",
    },
    { key: "stock", label: "In stock", type: "integer" },
    { key: "in_stock", label: "Available", type: "boolean", hidden: true },
    { key: "added_on", label: "Added", type: "date" },
    { key: "id", label: "Item", type: "integer", hidden: true },
  ],
  filters: [
    "category",
    { field: "price", control: "slider", min: 0, max: 500, step: 10 },
    { field: "in_stock", label: "In stock only", control: "switch" },
  ],
  defaultSort: [{ field: "name", direction: "asc" }],
};

export const STOREFRONT_PAGINATION: GridPagination = {
  grid: STOREFRONT_GRID_DEF,
  relation: STOREFRONT_RELATION,
};
