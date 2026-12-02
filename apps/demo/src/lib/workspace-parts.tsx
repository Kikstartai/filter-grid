import type { ReactNode } from "react";

import type { GridLayout } from "@kikstart/filter-grid";

import {
  CountDisplay,
  FacetPanel,
  FilterBar,
  FilterChips,
  FilterSidebar,
  SavedViews,
  LayoutSwitch,
  type LayoutOption,
} from "@kikstart/filter-grid-react/ui";

import { PhoneDefaultLayout } from "./phone-layout";
import { LAYOUTS } from "./site";
import { WorkspaceTotal } from "./workspace-total";

interface WorkspacePartsProps {
  facetFields: string[];
  layouts?: LayoutOption[];
  phoneLayout?: GridLayout | null;
  children: ReactNode;
}

export function WorkspaceParts({
  facetFields,
  layouts = LAYOUTS,
  phoneLayout = "list",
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
        <LayoutSwitch layouts={layouts} />
      </div>
      <div className="workspace-body">
        {facetFields.map((field) => (
          <FacetPanel key={field} field={field} />
        ))}
        <FilterBar />
        <div className="workspace-chips">
          <FilterSidebar />
          <FilterChips />
        </div>
        <div className="workspace-main">{children}</div>
      </div>
      <WorkspaceTotal />
    </>
  );
}
