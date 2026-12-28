import type { ReactNode } from "react";

import type { GridViewType } from "@kikstart/filter-grid";

import {
  FilterBar,
  FilterPills,
  FilterSidebar,
  FilterSidebarLayout,
  FilterSidebarToggle,
  GroupMenu,
  SavedViews,
  SearchFilter,
  SortMenu,
  ViewTypeSwitch,
} from "@kikstart/filter-grid-react/ui";

import { GridTools } from "./demo-grid";
import { PhoneDefaultViewType, savePickedViewType } from "./phone-view-type";
import { WorkspaceTotal } from "./workspace-total";

interface WorkspacePartsProps {
  filters?: "pills" | "sidebar";
  phoneViewType?: GridViewType | null;
  gridTools?: boolean;
  children: ReactNode;
}

interface WorkspaceFiltersProps {
  filters: "pills" | "sidebar";
  gridTools: boolean;
  children: ReactNode;
}

interface ToolsProps {
  show: boolean;
}

function Tools({ show }: ToolsProps) {
  if (!show) {
    return null;
  }
  return <GridTools />;
}

function WorkspaceFilters({
  filters,
  gridTools,
  children,
}: WorkspaceFiltersProps) {
  if (filters === "sidebar") {
    return (
      <FilterSidebar>
        <FilterBar>
          <SearchFilter />
          <SortMenu />
          <GroupMenu />
          <FilterSidebarToggle />
          <Tools show={gridTools} />
        </FilterBar>
        <FilterSidebarLayout>
          <FilterPills activeOnly />
          <div className="workspace-main">{children}</div>
        </FilterSidebarLayout>
      </FilterSidebar>
    );
  }
  return (
    <>
      <FilterBar>
        <SearchFilter />
        <SortMenu />
        <GroupMenu />
        <Tools show={gridTools} />
      </FilterBar>
      <FilterPills />
      <div className="workspace-main">{children}</div>
    </>
  );
}

export function WorkspaceParts({
  filters = "pills",
  phoneViewType = "cards",
  gridTools = true,
  children,
}: WorkspacePartsProps) {
  return (
    <>
      {phoneViewType ? <PhoneDefaultViewType viewType={phoneViewType} /> : null}
      <div className="workspace-tools">
        <span className="workspace-spacer" />
        <SavedViews />
        <ViewTypeSwitch
          onViewTypeChange={phoneViewType ? savePickedViewType : undefined}
        />
      </div>
      <div className="workspace-body">
        <WorkspaceFilters filters={filters} gridTools={gridTools}>
          {children}
        </WorkspaceFilters>
      </div>
      <WorkspaceTotal />
    </>
  );
}
