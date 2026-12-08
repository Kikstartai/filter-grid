import { Suspense, type ComponentType } from "react";

import {
  CountDisplay,
  DataGrid,
  FilterPills,
  TotalFooter,
} from "@kikstart/filter-grid-react/ui";

import type { PartName } from "@/lib/site";
import { SiteBrand } from "@/lib/site-brand";

import { OrdersQueryProvider } from "../orders-provider";
import {
  OrdersBoard,
  OrdersCardList,
  OrdersFilterBar,
  OrdersFilterSidebar,
} from "./orders-layouts";
import { QueryReadout } from "./query-readout";

const PARTS: Record<PartName, ComponentType> = {
  "filter-bar": OrdersFilterBar,
  pills: FilterPills,
  sidebar: OrdersFilterSidebar,
  count: CountDisplay,
  total: TotalFooter,
  grid: DataGrid,
  list: OrdersCardList,
  board: OrdersBoard,
};

interface OrdersPartProps {
  part: PartName;
  queryString: Promise<string>;
}

async function OrdersPartGrid({ part, queryString }: OrdersPartProps) {
  const Part = PARTS[part];
  return (
    <OrdersQueryProvider queryString={await queryString}>
      <QueryReadout />
      <Part />
    </OrdersQueryProvider>
  );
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

export function OrdersPart({ part, queryString }: OrdersPartProps) {
  return (
    <div className="part-page" data-solo-part={part}>
      <SiteBrand />
      <p className="part-intro">
        The <code>{part}</code> part mounted alone. It reads and writes the
        shared query state shown below, and the URL.
      </p>
      <Suspense fallback={<OrdersPartSkeleton />}>
        <OrdersPartGrid part={part} queryString={queryString} />
      </Suspense>
    </div>
  );
}
