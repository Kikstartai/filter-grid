"use client";

import { useState } from "react";

import { FilterGridProvider } from "@kikstart/filter-grid-react";
import {
  CountDisplay,
  DataGrid,
  FacetPanel,
  FilterChips,
  SortControl,
} from "@kikstart/filter-grid-react/ui";

import { CATALOG_GRID_DEF, listCatalogRows } from "../catalog-grid-def";

export function CatalogGrid() {
  const [rows] = useState(listCatalogRows);
  return (
    <FilterGridProvider
      locale="en-US"
      currency="USD"
      def={CATALOG_GRID_DEF}
      rows={rows}
    >
      <div className="workspace-tools">
        <CountDisplay />
      </div>
      <div className="workspace-body">
        <FacetPanel field="category" />
        <div className="workspace-chips">
          <SortControl />
          <FilterChips />
        </div>
        <div className="workspace-main">
          <DataGrid />
        </div>
      </div>
    </FilterGridProvider>
  );
}
