import { Suspense } from "react";

import { listGridCapabilities } from "@kikstart/filter-grid";

import { ByKikstart, SiteBrand } from "@/lib/site-brand";
import { GridTools } from "@/lib/demo-grid";
import { WorkspaceParts } from "@/lib/workspace-parts";
import { WorkspaceSkeleton } from "@/lib/workspace-skeleton";

import { ORDER_FACET_FIELDS, ORDERS_GRID_DEF } from "../orders-grid-def";
import { OrdersQueryProvider } from "../orders-provider";
import { OrdersLayouts } from "./orders-layouts";

interface OrdersWorkspaceProps {
  title: string;
  dir?: "rtl";
}

export function OrdersWorkspace({ title, dir }: OrdersWorkspaceProps) {
  return (
    <div className="workspace" dir={dir} data-dir={dir}>
      <header className="workspace-head">
        <SiteBrand />
        <h1>{title}</h1>
      </header>
      <Suspense
        fallback={
          <WorkspaceSkeleton
            def={ORDERS_GRID_DEF}
            capabilities={listGridCapabilities(ORDERS_GRID_DEF)}
          />
        }
      >
        <OrdersQueryProvider>
          <WorkspaceParts
            facetFields={ORDER_FACET_FIELDS}
            filters={dir === "rtl" ? "sidebar" : "pills"}
            tools={<GridTools />}
          >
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
