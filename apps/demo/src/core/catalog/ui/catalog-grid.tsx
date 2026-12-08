"use client";

import Link from "next/link";
import { useState } from "react";

import { FilterGridProvider } from "@kikstart/filter-grid-react";
import {
  CountDisplay,
  FacetPanel,
  FilterPills,
  LayoutSwitch,
  SortMenu,
  type LayoutOption,
} from "@kikstart/filter-grid-react/ui";

import { CATALOG_GRID_DEF, listCatalogRows } from "../catalog-grid-def";
import { CatalogLayouts } from "./catalog-layouts";

const CATALOG_LAYOUTS: LayoutOption[] = [
  { layout: "table", label: "Table" },
  { layout: "list", label: "List" },
];

export function CatalogGrid() {
  const [rows] = useState(listCatalogRows);
  return (
    <FilterGridProvider
      locale="en-US"
      currency="USD"
      def={CATALOG_GRID_DEF}
      rows={rows}
      link={Link}
    >
      <div className="workspace-tools">
        <CountDisplay />
        <span className="workspace-spacer" />
        <LayoutSwitch layouts={CATALOG_LAYOUTS} />
      </div>
      <div className="workspace-body">
        <FacetPanel field="category" />
        <SortMenu />
        <FilterPills activeOnly />
        <div className="workspace-main">
          <CatalogLayouts />
        </div>
      </div>
    </FilterGridProvider>
  );
}
