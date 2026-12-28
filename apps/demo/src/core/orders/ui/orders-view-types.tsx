"use client";

import {
  DataGrid,
  FilterBar,
  FilterSidebar,
  FilterSidebarLayout,
  FilterSidebarToggle,
  GridView,
  RowList,
  RowPanel,
  RowPanelLayout,
  StatusBoard,
  type GridViewProps,
} from "@kikstart/filter-grid-react/ui";

import { CardDefProvider } from "@/lib/demo-card";
import { DemoCardList } from "@/lib/demo-card-list";
import { DemoGrid } from "@/lib/demo-grid";
import { BulkAction } from "@/lib/demo-row-features";

import { ORDERS_CELLS } from "../orders-cells";
import { ORDERS_GRID_DEF } from "../orders-grid-def";
import { OrderCard } from "./order-card";
import { OrderPanelBody } from "./order-panel-body";
import { OrdersRowFooter } from "./orders-row-footer";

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

export function OrdersList() {
  return (
    <RowList
      titleField="customer_name"
      endFields={["order_number", "status_code", "total"]}
      cells={ORDERS_CELLS}
      selectionActions={<BulkAction def={ORDERS_GRID_DEF} />}
    />
  );
}

export function OrdersCards() {
  return (
    <CardDefProvider def={ORDERS_GRID_DEF}>
      <DemoCardList
        titleField="order_number"
        card={OrderCard}
        selectionActions={<BulkAction def={ORDERS_GRID_DEF} />}
      />
    </CardDefProvider>
  );
}

export function OrdersBoard() {
  return (
    <CardDefProvider def={ORDERS_GRID_DEF}>
      <StatusBoard titleField="order_number" card={OrderCard} />
    </CardDefProvider>
  );
}

function OrdersTable() {
  return (
    <DemoGrid
      def={ORDERS_GRID_DEF}
      labelField="order_number"
      cells={ORDERS_CELLS}
    />
  );
}

const ORDERS_VIEWS = {
  list: OrdersList,
  cards: OrdersCards,
  board: OrdersBoard,
} satisfies GridViewProps;

export function OrdersViewTypes() {
  return (
    <RowPanel
      titleField="order_number"
      cells={ORDERS_CELLS}
      body={OrderPanelBody}
      footer={(row) => <OrdersRowFooter row={row} />}
    >
      <RowPanelLayout>
        <GridView {...ORDERS_VIEWS} table={OrdersTable} />
      </RowPanelLayout>
    </RowPanel>
  );
}

function PlainOrdersTable() {
  return <DataGrid cells={ORDERS_CELLS} />;
}

export function OrdersGrid() {
  return <GridView {...ORDERS_VIEWS} table={PlainOrdersTable} />;
}
