"use client";

import { useState } from "react";

import { FilterGridProvider } from "@kikstart/filter-grid-react";
import {
  CountDisplay,
  ExportButton,
  FilterPills,
  GridView,
  ViewTypeSwitch,
  SortMenu,
} from "@kikstart/filter-grid-react/ui";

import { RowLink } from "@/lib/row-link";

import {
  CATALOG_FORMAT,
  CATALOG_GRID_DEF,
  listCatalogRows,
} from "../catalog-grid-def";
import { CatalogCards, CatalogList, CatalogTable } from "./catalog-views";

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
        <ViewTypeSwitch />
      </div>
      <div className="workspace-body">
        <SortMenu />
        <FilterPills />
        <div className="workspace-main">
          <GridView
            table={CatalogTable}
            list={CatalogList}
            cards={CatalogCards}
          />
        </div>
      </div>
    </FilterGridProvider>
  );
}
