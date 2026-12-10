"use client";

import { useState } from "react";

import {
  FilterGridProvider,
  useGridDisplay,
} from "@kikstart/filter-grid-react";
import {
  CountDisplay,
  DataGrid,
  ExportButton,
  FilterPills,
  LayoutSwitch,
  SortMenu,
  type LayoutOption,
} from "@kikstart/filter-grid-react/ui";

import { RowLink } from "@/lib/row-link";

import {
  CATALOG_FORMAT,
  CATALOG_GRID_DEF,
  listCatalogRows,
  toCatalogHref,
} from "../catalog-grid-def";
import { CatalogCards } from "./catalog-cards";

const CATALOG_LAYOUTS: LayoutOption[] = [
  { display: "table", label: "Table" },
  { display: "list", label: "List" },
];

function CatalogLayout() {
  const layout = useGridDisplay();
  if (layout === "list") {
    return <CatalogCards />;
  }
  return <DataGrid rowHref={toCatalogHref} />;
}

export function CatalogGrid() {
  const [rows] = useState(listCatalogRows);
  return (
    <FilterGridProvider
      locale={CATALOG_FORMAT.locale}
      currency={CATALOG_FORMAT.currency}
      def={CATALOG_GRID_DEF}
      rows={rows}
      link={RowLink}
    >
      <div className="workspace-tools">
        <CountDisplay />
        <span className="workspace-spacer" />
        <ExportButton />
        <LayoutSwitch layouts={CATALOG_LAYOUTS} />
      </div>
      <div className="workspace-body">
        <SortMenu />
        <FilterPills />
        <div className="workspace-main">
          <CatalogLayout />
        </div>
      </div>
    </FilterGridProvider>
  );
}
