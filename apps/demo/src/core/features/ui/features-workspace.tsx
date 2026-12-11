import { Suspense } from "react";

import { listGridCapabilities } from "@kikstart/filter-grid";

import { ByKikstart } from "@/lib/site-brand";
import { SkeletonHead, WorkspaceHead } from "@/lib/workspace-head";
import { WorkspaceParts } from "@/lib/workspace-parts";
import { WorkspaceSkeleton } from "@/lib/workspace-skeleton";

import { TASKS_GRID_DEF } from "../../tasks/tasks-grid-def";
import { FeaturesQueryProvider, FeaturesView } from "../features-provider";
import { FeatureGuide } from "./feature-guide";

const FEATURES_TITLE = "Grid features";

function FeaturesFallback() {
  return (
    <>
      <SkeletonHead title={FEATURES_TITLE} />
      <div className="feature-guide" aria-hidden="true" />
      <WorkspaceSkeleton
        def={TASKS_GRID_DEF}
        capabilities={listGridCapabilities(TASKS_GRID_DEF, true)}
      />
    </>
  );
}

export function FeaturesWorkspace() {
  return (
    <div className="workspace" data-source="memory">
      <Suspense fallback={<FeaturesFallback />}>
        <FeaturesQueryProvider>
          <WorkspaceHead title={FEATURES_TITLE} />
          <FeatureGuide />
          <WorkspaceParts phoneViewType={null}>
            <FeaturesView />
          </WorkspaceParts>
        </FeaturesQueryProvider>
      </Suspense>
      <footer className="workspace-foot">
        <ByKikstart />
      </footer>
    </div>
  );
}
