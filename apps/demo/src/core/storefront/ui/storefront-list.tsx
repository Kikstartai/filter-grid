"use client";

import { useState } from "react";

import {
  FilterPills,
  FilterSidebar,
  FilterSidebarLayout,
  FilterSidebarToggle,
  PagedList,
  SortMenu,
} from "@kikstart/filter-grid-react/ui";

import { CardColumnsControl } from "@/lib/card-columns-control";
import { CardDefProvider } from "@/lib/demo-card";

import { STOREFRONT_GRID_DEF } from "../storefront-grid-def";
import { ProductCard } from "./product-card";

export function StorefrontList() {
  const [columns, setColumns] = useState(4);
  return (
    <FilterSidebar>
      <div className="workspace-tools">
        <FilterSidebarToggle />
        <SortMenu />
        <span className="workspace-spacer" />
        <CardColumnsControl columns={columns} onColumnsChange={setColumns} />
      </div>
      <div className="workspace-body">
        <FilterSidebarLayout>
          <FilterPills activeOnly />
          <CardDefProvider def={STOREFRONT_GRID_DEF}>
            <PagedList
              titleField="name"
              card={ProductCard}
              maxColumns={columns}
            />
          </CardDefProvider>
        </FilterSidebarLayout>
      </div>
    </FilterSidebar>
  );
}
