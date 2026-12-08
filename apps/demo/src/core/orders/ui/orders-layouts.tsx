"use client";

import { useGridLayout } from "@kikstart/filter-grid-react";
import {
  DataGrid,
  FilterBar,
  FilterSidebar,
  FilterSidebarLayout,
  FilterSidebarToggle,
  RowPanel,
  RowPanelLayout,
  StatusBoard,
} from "@kikstart/filter-grid-react/ui";

import { DemoCardList } from "@/lib/demo-card-list";
import { DemoGrid } from "@/lib/demo-grid";

import { ORDERS_CELLS } from "../orders-cells";
import { ORDERS_GRID_DEF } from "../orders-grid-def";
import { OrderCard } from "./order-card";
import { OrdersRowFooter } from "./orders-row-footer";

const BOARD_DETAIL_FIELDS = ["customer_name", "total", "created_at"];

export function OrdersFilterBar() {
  return <FilterBar />;
}

export function OrdersFilterSidebar() {
  return (
    <FilterSidebar>
      <FilterSidebarToggle />
      <FilterSidebarLayout>{null}</FilterSidebarLayout>
    </FilterSidebar>
  );
}

export function OrdersCardList() {
  return (
    <DemoCardList
      def={ORDERS_GRID_DEF}
      titleField="order_number"
      card={OrderCard}
    />
  );
}

export function OrdersBoard() {
  return (
    <StatusBoard titleField="order_number" detailFields={BOARD_DETAIL_FIELDS} />
  );
}

export function OrdersGrid() {
  return <DataGrid cells={ORDERS_CELLS} />;
}

export function OrdersLayouts() {
  return (
    <RowPanel
      titleField="order_number"
      cells={ORDERS_CELLS}
      footer={(row) => <OrdersRowFooter row={row} />}
    >
      <RowPanelLayout>
        <OrdersLayout />
      </RowPanelLayout>
    </RowPanel>
  );
}

function OrdersLayout() {
  const layout = useGridLayout();
  if (layout === "list") {
    return <OrdersCardList />;
  }
  if (layout === "board") {
    return <OrdersBoard />;
  }
  return (
    <DemoGrid
      def={ORDERS_GRID_DEF}
      labelField="order_number"
      cells={ORDERS_CELLS}
    />
  );
}
