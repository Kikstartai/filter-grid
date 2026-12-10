import type { ReactNode } from "react";

import type { GridDisplay } from "@kikstart/filter-grid";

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
  LayoutSwitch,
  type LayoutOption,
} from "@kikstart/filter-grid-react/ui";

import { GridTools } from "./demo-grid";
import { PhoneDefaultLayout, savePickedLayout } from "./phone-layout";
import { LAYOUTS } from "./site";
import { WorkspaceTotal } from "./workspace-total";

interface WorkspacePartsProps {
  filters?: "pills" | "sidebar";
  layouts?: LayoutOption[];
  phoneLayout?: GridDisplay | null;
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
  layouts = LAYOUTS,
  phoneLayout = "list",
  gridTools = true,
  children,
}: WorkspacePartsProps) {
  const phoneDefault = layouts.some((option) => option.display === phoneLayout)
    ? phoneLayout
    : null;
  return (
    <>
      {phoneDefault ? <PhoneDefaultLayout layout={phoneDefault} /> : null}
      <div className="workspace-tools">
        <span className="workspace-spacer" />
        <SavedViews />
        <LayoutSwitch
          layouts={layouts}
          onDisplayChange={phoneDefault ? savePickedLayout : undefined}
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
