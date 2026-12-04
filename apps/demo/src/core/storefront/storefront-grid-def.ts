import type { BaseGridDef, FieldOption } from "@kikstart/filter-grid";

export const STOREFRONT_RELATION = "catalog_products";
export const STOREFRONT_PAGE_SIZE = 24;
export const STOREFRONT_FACET_FIELD = "category";

const CATEGORIES: FieldOption[] = [
  { value: "lighting", label: "Lighting" },
  { value: "kitchen", label: "Kitchen" },
  { value: "furniture", label: "Furniture" },
  { value: "textiles", label: "Textiles" },
  { value: "decor", label: "Decor" },
];

export const STOREFRONT_GRID_DEF: BaseGridDef = {
  id: "storefront",
  fields: [
    { key: "name", label: "Product", type: "text", sortable: true },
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
      sortable: true,
    },
    { key: "stock", label: "In stock", type: "integer" },
    { key: "added_on", label: "Added", type: "date" },
    { key: "id", label: "Item", type: "integer", hidden: true },
  ],
  filters: [STOREFRONT_FACET_FIELD],
  defaultSort: [{ field: "name", direction: "asc" }],
};
