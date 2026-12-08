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
          <PagedList
            titleField="name"
            badgeField="category"
            maxColumns={columns}
          />
        </FilterSidebarLayout>
      </div>
    </FilterSidebar>
  );
}
