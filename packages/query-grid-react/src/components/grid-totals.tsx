"use client";

import type { CSSProperties } from "react";

import type { GridColumn } from "./column-state.ts";
import {
  resolveCellState,
  resolveTotalsState,
  TotalCaption,
  TotalCellValue,
  TotalCellView,
  type TotalCell,
} from "./count-display.tsx";
import type { FieldDef } from "./fields.ts";
import { SELECT_COLUMN_WIDTH } from "./grid-header.tsx";
import { useMessages } from "./messages.tsx";

export const TOTAL_ROW_HEIGHT = 36;
export const TOTAL_CAPTION_HEIGHT = 24;
export const TOTALS_HEIGHT = TOTAL_ROW_HEIGHT + TOTAL_CAPTION_HEIGHT;

const EDGE_CELL_STYLE: CSSProperties = {
  position: "sticky",
  zIndex: 1,
  display: "flex",
  flexShrink: 0,
  boxSizing: "border-box",
};

interface GridTotalsProps {
  totals: TotalCell[];
  columns: GridColumn<FieldDef>[];
  lead: number;
  trail: number;
  totalWidth: number;
}

interface TotalColumnCellProps {
  column: GridColumn<FieldDef>;
  cell: TotalCell | undefined;
  lead: number;
  labelled: boolean;
}

function TotalColumnContent({
  cell,
  labelled,
}: Pick<TotalColumnCellProps, "cell" | "labelled">) {
  const messages = useMessages();
  if (cell?.value || cell?.reason) {
    return <TotalCellValue cell={cell} />;
  }
  if (cell) {
    return null;
  }
  if (labelled) {
    return <bdi className="qg-total-label">{messages.totalRow}</bdi>;
  }
  return null;
}

function TotalColumnCell({
  column,
  cell,
  lead,
  labelled,
}: TotalColumnCellProps) {
  return (
    <div
      className="qg-cell"
      role="gridcell"
      data-type={column.field.type}
      data-pinned={column.pinned ? "" : undefined}
      data-total-field={cell ? column.field.key : undefined}
      data-total={cell ? resolveCellState(cell) : undefined}
      title={cell?.reason ?? undefined}
      style={{
        flexShrink: 0,
        boxSizing: "border-box",
        width: column.width,
        position: column.pinned ? "sticky" : undefined,
        zIndex: column.pinned ? 1 : undefined,
        insetInlineStart: column.pinned ? lead + column.start : undefined,
      }}
    >
      <TotalColumnContent cell={cell} labelled={labelled} />
    </div>
  );
}

function LeadCells({ lead }: { lead: number }) {
  const rail = lead - SELECT_COLUMN_WIDTH;
  return (
    <>
      <div
        className="qg-cell qg-select-cell"
        role="gridcell"
        style={{
          ...EDGE_CELL_STYLE,
          insetInlineStart: 0,
          width: SELECT_COLUMN_WIDTH,
        }}
      />
      {rail > 0 ? (
        <div
          className="qg-cell qg-reorder-cell"
          role="gridcell"
          style={{
            ...EDGE_CELL_STYLE,
            insetInlineStart: SELECT_COLUMN_WIDTH,
            width: rail,
          }}
        />
      ) : null}
    </>
  );
}

function TrailCell({ width }: { width: number }) {
  if (width === 0) {
    return null;
  }
  return (
    <div
      className="qg-cell qg-actions-cell"
      role="gridcell"
      style={{ ...EDGE_CELL_STYLE, insetInlineEnd: 0, width }}
    />
  );
}

export function GridTotals({
  totals,
  columns,
  lead,
  trail,
  totalWidth,
}: GridTotalsProps) {
  const messages = useMessages();
  if (totals.length === 0) {
    return null;
  }
  const cellOf = (key: string) => totals.find((cell) => cell.field.key === key);
  const hidden = totals.filter(
    (cell) => !columns.some((column) => column.field.key === cell.field.key),
  );
  const labelKey =
    columns[0] && !cellOf(columns[0].field.key) ? columns[0].field.key : null;
  return (
    <div
      className="qg-totals"
      role="rowgroup"
      data-part="grid-totals"
      data-total={resolveTotalsState(totals)}
      style={{
        position: "sticky",
        bottom: 0,
        zIndex: 2,
        flexShrink: 0,
        marginBlockStart: "auto",
        width: totalWidth,
      }}
    >
      <div
        className="qg-total-row"
        role="row"
        aria-label={messages.totalRow}
        style={{ display: "flex", height: TOTAL_ROW_HEIGHT }}
      >
        <LeadCells lead={lead} />
        {columns.map((column) => (
          <TotalColumnCell
            key={column.field.key}
            column={column}
            cell={cellOf(column.field.key)}
            lead={lead}
            labelled={column.field.key === labelKey}
          />
        ))}
        <TrailCell width={trail} />
      </div>
      <div
        className="qg-total-caption"
        data-part="grid-total-caption"
        style={{
          position: "sticky",
          insetInlineStart: 0,
          display: "flex",
          alignItems: "center",
          width: "fit-content",
          height: TOTAL_CAPTION_HEIGHT,
        }}
      >
        {hidden.map((cell) => (
          <TotalCellView key={cell.field.key} cell={cell} />
        ))}
        <TotalCaption totals={totals} />
      </div>
    </div>
  );
}
