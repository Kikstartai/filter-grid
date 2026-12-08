import type { ReactNode } from "react";

import { CountDisplay } from "@kikstart/filter-grid-react/ui";

import { SiteBrand } from "./site-brand";

interface WorkspaceHeadProps {
  title: string;
  children?: ReactNode;
}

export function WorkspaceHead({ title, children }: WorkspaceHeadProps) {
  return (
    <header className="workspace-head">
      <SiteBrand />
      <div className="workspace-title">
        <h1>{title}</h1>
        <CountDisplay />
      </div>
      {children}
    </header>
  );
}

export function SkeletonHead({ title, children }: WorkspaceHeadProps) {
  return (
    <header className="workspace-head">
      <SiteBrand />
      <div className="workspace-title">
        <h1>{title}</h1>
        <span className="skeleton skeleton-count" aria-hidden="true" />
      </div>
      {children}
    </header>
  );
}
