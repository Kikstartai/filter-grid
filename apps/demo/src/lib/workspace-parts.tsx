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
  type ViewTypeOption,
} from "@kikstart/filter-grid-react/ui";

import { GridTools } from "./demo-grid";
import { PhoneDefaultViewType, savePickedViewType } from "./phone-view-type";
import { VIEW_TYPES } from "./site";
import { WorkspaceTotal } from "./workspace-total";

interface WorkspacePartsProps {
  filters?: "pills" | "sidebar";
  viewTypes?: ViewTypeOption[];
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
  viewTypes = VIEW_TYPES,
  phoneViewType = "list",
  gridTools = true,
  children,
}: WorkspacePartsProps) {
  const phoneDefault = viewTypes.some(
    (option) => option.viewType === phoneViewType,
  )
    ? phoneViewType
    : null;
  return (
    <>
      {phoneDefault ? <PhoneDefaultViewType viewType={phoneDefault} /> : null}
      <div className="workspace-tools">
        <span className="workspace-spacer" />
        <SavedViews />
        <ViewTypeSwitch
          viewTypes={viewTypes}
          onViewTypeChange={phoneDefault ? savePickedViewType : undefined}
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
