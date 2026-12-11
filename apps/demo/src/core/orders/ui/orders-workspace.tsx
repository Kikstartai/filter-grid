import { Suspense } from "react";

import { listGridCapabilities } from "@kikstart/filter-grid";

import { toQueryString, type SearchParams } from "@/lib/query-string";
import { ByKikstart } from "@/lib/site-brand";
import { SkeletonHead, WorkspaceHead } from "@/lib/workspace-head";
import { WorkspaceParts } from "@/lib/workspace-parts";
import { WorkspaceSkeleton } from "@/lib/workspace-skeleton";

import { ORDERS_GRID_DEF } from "../orders-grid-def";
import { OrdersQueryProvider } from "../orders-provider";
import { readFirstOrdersPage } from "../orders-server";
import { OrdersViewTypes } from "./orders-view-types";

interface OrdersWorkspaceProps {
  title: string;
  searchParams: Promise<SearchParams>;
  dir?: "rtl";
}

async function OrdersGrid({ title, searchParams, dir }: OrdersWorkspaceProps) {
  const queryString = toQueryString(await searchParams);
  const initialPage = await readFirstOrdersPage(queryString);
  return (
    <OrdersQueryProvider queryString={queryString} initialPage={initialPage}>
      <WorkspaceHead title={title} />
      <WorkspaceParts filters={dir === "rtl" ? "sidebar" : "pills"}>
        <OrdersViewTypes />
      </WorkspaceParts>
    </OrdersQueryProvider>
  );
}

export function OrdersWorkspace({
  title,
  searchParams,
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
        <OrdersGrid title={title} searchParams={searchParams} dir={dir} />
      </Suspense>
      <footer className="workspace-foot">
        <ByKikstart />
      </footer>
    </div>
  );
}
