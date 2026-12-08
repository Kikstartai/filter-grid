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
  queryString: Promise<string>;
  dir?: "rtl";
}

async function OrdersGrid({ title, queryString, dir }: OrdersWorkspaceProps) {
  return (
    <OrdersQueryProvider queryString={await queryString}>
      <WorkspaceHead title={title} />
      <WorkspaceParts filters={dir === "rtl" ? "sidebar" : "pills"}>
        <OrdersLayouts />
      </WorkspaceParts>
    </OrdersQueryProvider>
  );
}

export function OrdersWorkspace({
  title,
  queryString,
  dir,
}: OrdersWorkspaceProps) {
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
        <OrdersGrid title={title} queryString={queryString} dir={dir} />
      </Suspense>
      <footer className="workspace-foot">
        <ByKikstart />
      </footer>
    </div>
  );
}
