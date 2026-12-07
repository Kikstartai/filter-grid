import { Suspense, type ComponentType } from "react";

import {
  CountDisplay,
  DataGrid,
  FacetPanel,
  FilterPills,
  TotalFooter,
} from "@kikstart/filter-grid-react/ui";

import type { PartName } from "@/lib/site";
import { SiteBrand } from "@/lib/site-brand";

import { ORDERS_LANE_FIELD } from "../orders-grid-def";
import { OrdersQueryProvider } from "../orders-provider";
import {
  OrdersBoard,
  OrdersCardList,
  OrdersFilterBar,
  OrdersFilterSidebar,
} from "./orders-layouts";
import { QueryReadout } from "./query-readout";

function OrdersFacetPanel() {
  return <FacetPanel field={ORDERS_LANE_FIELD} />;
}

const PARTS: Record<PartName, ComponentType> = {
  "filter-bar": OrdersFilterBar,
  pills: FilterPills,
  sidebar: OrdersFilterSidebar,
  facets: OrdersFacetPanel,
  count: CountDisplay,
  total: TotalFooter,
  grid: DataGrid,
  list: OrdersCardList,
  board: OrdersBoard,
};

interface OrdersPartProps {
  part: PartName;
}

function OrdersPartSkeleton() {
  return (
    <>
      <span className="skeleton part-readout" aria-hidden="true" />
      <span
        className="skeleton skeleton-part"
        data-skeleton="part"
        role="status"
        aria-label="The part is on its way"
      />
    </>
  );
}

export function OrdersPartPageSkeleton() {
  return (
    <div className="part-page">
      <SiteBrand />
      <OrdersPartSkeleton />
    </div>
  );
}

export function OrdersPart({ part }: OrdersPartProps) {
  const Part = PARTS[part];
  return (
    <div className="part-page" data-solo-part={part}>
      <SiteBrand />
      <p className="part-intro">
        The <code>{part}</code> part mounted alone. It reads and writes the
        shared query state shown below, and the URL.
      </p>
      <Suspense fallback={<OrdersPartSkeleton />}>
        <OrdersQueryProvider>
          <QueryReadout />
          <Part />
        </OrdersQueryProvider>
      </Suspense>
    </div>
  );
}
