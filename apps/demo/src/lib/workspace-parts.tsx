import type { ReactNode } from "react";

import type { GridView } from "@kikstart/filter-grid";

import {
  CountDisplay,
  FacetPanel,
  FilterBar,
  FilterChips,
  FilterSidebar,
  SavedViews,
  ViewSwitch,
  type ViewOption,
} from "@kikstart/filter-grid-react/ui";

import { PhoneDefaultView } from "./phone-view";
import { VIEWS } from "./site";
import { WorkspaceTotal } from "./workspace-total";

interface WorkspacePartsProps {
  facetFields: string[];
  filterFields?: string[];
  barFields?: string[];
  views?: ViewOption[];
  phoneView?: GridView | null;
  children: ReactNode;
}

export function WorkspaceParts({
  facetFields,
  filterFields,
  barFields,
  views = VIEWS,
  phoneView = "list",
  children,
}: WorkspacePartsProps) {
  const phoneDefault = views.some((option) => option.view === phoneView)
    ? phoneView
    : null;
  return (
    <>
      {phoneDefault ? <PhoneDefaultView view={phoneDefault} /> : null}
      <div className="workspace-tools">
        <CountDisplay />
        <span className="workspace-spacer" />
        <SavedViews />
        <ViewSwitch views={views} />
      </div>
      <div className="workspace-body">
        {facetFields.map((field) => (
          <FacetPanel key={field} field={field} />
        ))}
        <FilterBar fields={barFields ?? filterFields} />
        <div className="workspace-chips">
          <FilterSidebar fields={filterFields} />
          <FilterChips />
        </div>
        <div className="workspace-main">{children}</div>
      </div>
      <WorkspaceTotal />
    </>
  );
}
