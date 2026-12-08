import { Suspense } from "react";

import { listGridCapabilities } from "@kikstart/filter-grid";

import { ByKikstart } from "@/lib/site-brand";
import { SkeletonHead, WorkspaceHead } from "@/lib/workspace-head";
import { WorkspaceParts } from "@/lib/workspace-parts";
import { WorkspaceSkeleton } from "@/lib/workspace-skeleton";

import { ORDERS_GRID_DEF } from "../orders-grid-def";
import { OrdersQueryProvider } from "../orders-provider";
import { OrdersLayouts } from "./orders-layouts";

interface OrdersWorkspaceProps {
  title: string;
  dir?: "rtl";
}

export function OrdersWorkspace({ title, dir }: OrdersWorkspaceProps) {
  return (
    <div className="workspace" dir={dir} data-dir={dir}>
      <Suspense
        fallback={
          <>
            <SkeletonHead title={title} />
            <WorkspaceSkeleton
              def={ORDERS_GRID_DEF}
              capabilities={listGridCapabilities(ORDERS_GRID_DEF)}
            />
          </>
        }
      >
        <OrdersQueryProvider>
          <WorkspaceHead title={title} />
          <WorkspaceParts filters={dir === "rtl" ? "sidebar" : "pills"}>
            <OrdersLayouts />
          </WorkspaceParts>
        </OrdersQueryProvider>
      </Suspense>
      <footer className="workspace-foot">
        <ByKikstart />
      </footer>
    </div>
  );
}
