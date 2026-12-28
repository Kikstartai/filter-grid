"use client";

import type { ComponentType } from "react";

import type { GridViewType } from "@kikstart/filter-grid";

import { useGridViewType } from "../provider/filter-grid-hooks.ts";
import { CardList } from "./card-list.tsx";
import { DataGrid } from "./data-grid.tsx";
import { RowList } from "./row-list.tsx";
import { StatusBoard } from "./status-board.tsx";

export type GridViewProps = Partial<Record<GridViewType, ComponentType>>;

const DEFAULT_VIEWS: Record<GridViewType, ComponentType> = {
  table: DataGrid,
  list: RowList,
  cards: CardList,
  board: StatusBoard,
};

export function GridView(views: GridViewProps) {
  const viewType = useGridViewType();
  const View = views[viewType] ?? DEFAULT_VIEWS[viewType];
  return <View />;
}
