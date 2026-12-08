import type { ReactNode } from "react";

import type { GridRow, GridValue, LoadStatus } from "@kikstart/filter-grid";

export type CellRenderer = (value: GridValue, row: GridRow) => ReactNode;

export type GridCells = Partial<Record<string, CellRenderer>>;

export interface ControlOption {
  value: string;
  label: string;
  disabled?: boolean;
  reason?: string | null;
}

export interface ControlState {
  disabled?: boolean;
  reason?: string | null;
}

export interface RowWindow {
  rows: GridRow[];
  hasNext: boolean;
  onEndReached: () => void;
  onRetry?: () => void;
  loading: boolean;
  error?: string | null;
  pages?: number;
}

export type { LoadStatus };
