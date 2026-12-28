import { Suspense, type ComponentType } from "react";

import {
  CountDisplay,
  DataGrid,
  FilterPills,
  TotalFooter,
} from "@kikstart/filter-grid-react/ui";

import { toQueryString, type SearchParams } from "@/lib/query-string";
import type { PartName } from "@/lib/site";
import { SiteBrand } from "@/lib/site-brand";

import { OrdersQueryProvider } from "../orders-provider";
import {
  OrdersBoard,
  OrdersCards,
  OrdersFilterBar,
  OrdersFilterSidebar,
  OrdersList,
} from "./orders-view-types";
import { QueryReadout } from "./query-readout";

const PARTS: Record<PartName, ComponentType> = {
  "filter-bar": OrdersFilterBar,
  pills: FilterPills,
  sidebar: OrdersFilterSidebar,
  count: CountDisplay,
  total: TotalFooter,
  grid: DataGrid,
  list: OrdersList,
  cards: OrdersCards,
  board: OrdersBoard,
};

interface OrdersPartProps {
  part: PartName;
  searchParams: Promise<SearchParams>;
}

async function OrdersPartGrid({ part, searchParams }: OrdersPartProps) {
  const Part = PARTS[part];
  return (
    <OrdersQueryProvider queryString={toQueryString(await searchParams)}>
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

export function OrdersPart({ part, searchParams }: OrdersPartProps) {
  return (
    <div className="part-page" data-solo-part={part}>
      <SiteBrand />
      <Suspense fallback={<OrdersPartSkeleton />}>
        <OrdersPartGrid part={part} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
