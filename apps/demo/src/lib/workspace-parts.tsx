import type { ReactNode } from "react";

import type { GridLayout } from "@kikstart/filter-grid";

import {
  CountDisplay,
  FacetPanel,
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
  facetFields: string[];
  filters?: "pills" | "sidebar";
  layouts?: LayoutOption[];
  phoneLayout?: GridLayout | null;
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
  facetFields,
  filters = "pills",
  layouts = LAYOUTS,
  phoneLayout = "list",
  gridTools = true,
  children,
}: WorkspacePartsProps) {
  const phoneDefault = layouts.some((option) => option.layout === phoneLayout)
    ? phoneLayout
    : null;
  return (
    <>
      {phoneDefault ? <PhoneDefaultLayout layout={phoneDefault} /> : null}
      <div className="workspace-tools">
        <CountDisplay />
        <span className="workspace-spacer" />
        <SavedViews />
        <LayoutSwitch
          layouts={layouts}
          onLayoutChange={phoneDefault ? savePickedLayout : undefined}
        />
      </div>
      <div className="workspace-body">
        {facetFields.map((field) => (
          <FacetPanel key={field} field={field} />
        ))}
        <WorkspaceFilters filters={filters} gridTools={gridTools}>
          {children}
        </WorkspaceFilters>
      </div>
      <WorkspaceTotal />
    </>
  );
}
