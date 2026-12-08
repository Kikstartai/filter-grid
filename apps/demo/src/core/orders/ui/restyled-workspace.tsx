import { Suspense } from "react";

import { listGridCapabilities } from "@kikstart/filter-grid";

import { CountDisplay, FilterPills } from "@kikstart/filter-grid-react/ui";

import { toQueryString, type SearchParams } from "@/lib/query-string";
import { SiteBrand } from "@/lib/site-brand";
import {
  SkeletonFilters,
  SkeletonPills,
  SkeletonGrid,
  SkeletonTools,
} from "@/lib/workspace-skeleton";

import { ORDERS_GRID_DEF } from "../orders-grid-def";
import { OrdersFilterBar, OrdersGrid } from "./orders-layouts";
import { OrdersQueryProvider } from "../orders-provider";

function RestyledSkeleton() {
  return (
    <>
      <SkeletonTools />
      <div
        className="workspace-body"
        data-skeleton="restyled"
        role="status"
        aria-label="The grid is on its way"
      >
        <SkeletonFilters def={ORDERS_GRID_DEF} />
        <SkeletonPills
          def={ORDERS_GRID_DEF}
          capabilities={listGridCapabilities(ORDERS_GRID_DEF)}
        />
        <SkeletonGrid />
      </div>
    </>
  );
}

interface RestyledWorkspaceProps {
  searchParams: Promise<SearchParams>;
}

async function RestyledGrid({ searchParams }: RestyledWorkspaceProps) {
  return (
    <OrdersQueryProvider queryString={toQueryString(await searchParams)}>
      <div className="workspace-tools">
        <CountDisplay />
      </div>
      <div className="workspace-body">
        <OrdersFilterBar />
        <FilterPills />
        <OrdersGrid />
      </div>
    </OrdersQueryProvider>
  );
}

export function RestyledWorkspace({ searchParams }: RestyledWorkspaceProps) {
  return (
    <div className="restyled workspace">
      <header className="workspace-head">
        <SiteBrand />
        <div className="workspace-title">
          <h1>Orders, restyled</h1>
        </div>
      </header>
      <p className="workspace-note">
        The same parts as the grid route. One short stylesheet repoints UI
        SDK&apos;s <code>--ui-*</code> tokens and adds three grid rules; nothing
        in the package changed.
      </p>
      <Suspense fallback={<RestyledSkeleton />}>
        <RestyledGrid searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
