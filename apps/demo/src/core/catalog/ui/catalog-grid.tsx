"use client";

import { useState } from "react";

import {
  FilterGridProvider,
  useGridViewType,
} from "@kikstart/filter-grid-react";
import {
  CountDisplay,
  DataGrid,
  ExportButton,
  FilterPills,
  ViewTypeSwitch,
  SortMenu,
  type ViewTypeOption,
} from "@kikstart/filter-grid-react/ui";

import { RowLink } from "@/lib/row-link";

import {
  CATALOG_FORMAT,
  CATALOG_GRID_DEF,
  listCatalogRows,
  toCatalogHref,
} from "../catalog-grid-def";
import { CatalogCards } from "./catalog-cards";

const CATALOG_VIEW_TYPES: ViewTypeOption[] = [
  { viewType: "table", label: "Table" },
  { viewType: "list", label: "List" },
];

function CatalogViewType() {
  const viewType = useGridViewType();
  if (viewType === "list") {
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
        <ViewTypeSwitch viewTypes={CATALOG_VIEW_TYPES} />
      </div>
      <div className="workspace-body">
        <SortMenu />
        <FilterPills />
        <div className="workspace-main">
          <CatalogViewType />
        </div>
      </div>
    </FilterGridProvider>
  );
}
