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
  SavedViews,
  LayoutSwitch,
  type LayoutOption,
} from "@kikstart/filter-grid-react/ui";

import { PhoneDefaultLayout, savePickedLayout } from "./phone-layout";
import { LAYOUTS } from "./site";
import { WorkspaceTotal } from "./workspace-total";

interface WorkspacePartsProps {
  facetFields: string[];
  filters?: "pills" | "sidebar";
  layouts?: LayoutOption[];
  phoneLayout?: GridLayout | null;
  tools?: ReactNode;
  children: ReactNode;
}

interface WorkspaceFiltersProps {
  filters: "pills" | "sidebar";
  tools?: ReactNode;
  children: ReactNode;
}

function WorkspaceFilters({ filters, tools, children }: WorkspaceFiltersProps) {
  if (filters === "sidebar") {
    return (
      <FilterSidebar>
        <FilterBar>
          <FilterSidebarToggle />
          {tools}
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
      <FilterBar>{tools}</FilterBar>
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
  tools,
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
        <WorkspaceFilters filters={filters} tools={tools}>
          {children}
        </WorkspaceFilters>
      </div>
      <WorkspaceTotal />
    </>
  );
}
