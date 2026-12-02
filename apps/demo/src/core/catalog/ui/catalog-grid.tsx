"use client";

import { useState } from "react";

import type { BaseFieldDef, GridRow, SortState } from "@kikstart/filter-grid";
import {
  CountDisplay,
  DataGrid,
  FacetPanel,
  FilterChips,
  SortControl,
} from "@kikstart/filter-grid-react/components";

const CATEGORIES = [
  { value: "fruit", label: "Fruit" },
  { value: "vegetable", label: "Vegetable" },
  { value: "grain", label: "Grain" },
];

const FIELDS: BaseFieldDef[] = [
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
  { key: "stock", label: "Stock", type: "integer", width: 100 },
  { key: "id", label: "ID", type: "text", hidden: true },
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

const ROWS: GridRow[] = Array.from({ length: 60 }, (_, index) => ({
  id: `item-${index + 1}`,
  name: `${NAMES[index % NAMES.length]} ${Math.floor(index / NAMES.length) + 1}`,
  category: CATEGORIES[index % CATEGORIES.length].value,
  price: 250 + ((index * 137) % 900),
  stock: (index * 29) % 180,
}));

function compare(a: GridRow, b: GridRow, sort: SortState): number {
  const left = a[sort.field] ?? "";
  const right = b[sort.field] ?? "";
  const order = left < right ? -1 : Number(left > right);
  return sort.direction === "asc" ? order : -order;
}

export function CatalogGrid() {
  const [categories, setCategories] = useState<string[]>([]);
  const [sort, setSort] = useState<SortState>({
    field: "name",
    direction: "asc",
  });
  const rows = ROWS.filter(
    (row) =>
      categories.length === 0 || categories.includes(String(row.category)),
  ).sort((a, b) => compare(a, b, sort));
  const countOf = (category: string) =>
    ROWS.filter((row) => row.category === category).length;
  return (
    <>
      <div className="workspace-tools">
        <CountDisplay
          status="idle"
          value={{ count: rows.length, capped: false, source: "exact" }}
        />
      </div>
      <div className="workspace-body">
        <FacetPanel
          label="Category"
          options={CATEGORIES.map((category) => ({
            ...category,
            count: countOf(category.value),
          }))}
          values={categories}
          onValuesChange={setCategories}
          multiple
          total={ROWS.length}
        />
        <div className="workspace-chips">
          <SortControl
            options={FIELDS.filter((field) => !field.hidden).map((field) => ({
              value: field.key,
              label: field.label,
            }))}
            sort={[sort]}
            onSortChange={(field, direction) => setSort({ field, direction })}
          />
          <FilterChips
            chips={[
              {
                id: "category",
                type: "equals",
                label: "Category:",
                values: categories.map((category) => ({
                  id: category,
                  label:
                    CATEGORIES.find((item) => item.value === category)?.label ??
                    category,
                })),
                removable: true,
              },
            ].filter((chip) => chip.values.length > 0)}
            onRemove={(_chip, value) =>
              setCategories(categories.filter((category) => category !== value))
            }
            onReset={() => setCategories([])}
          />
        </div>
        <div className="workspace-main">
          <DataGrid
            fields={FIELDS}
            rows={rows}
            hasNext={false}
            onEndReached={() => undefined}
            loading={false}
            sort={sort}
            sortableFields={["name", "category", "price", "stock"]}
            onSortChange={(field, direction) => setSort({ field, direction })}
            resetKey={`${categories.join(",")}|${sort.field}|${sort.direction}`}
          />
        </div>
      </div>
    </>
  );
}
