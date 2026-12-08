"use client";

import type { BaseFieldDef } from "@kikstart/filter-grid";
import type { CSSProperties } from "react";

import type { GridColumn } from "@kikstart/filter-grid";
import {
  resolveCellState,
  listTotalReasons,
  resolveTotalsState,
  TotalCaption,
  TotalCellValue,
  TotalCellView,
  type TotalCell,
} from "./count-display.tsx";
import { SELECT_COLUMN_WIDTH } from "./grid-header.tsx";
import { useFormat } from "./messages.tsx";
import {
  columnStyle,
  hiddenTotalDisplay,
  TRAIL_ORDER,
  type CellPlacement,
  type LayoutPaint,
} from "./layout-paint.ts";

export const TOTAL_ROW_HEIGHT = 36;
const TOTAL_CAPTION_HEIGHT = 24;

export const STICKY_CELL_STYLE: CSSProperties = {
  position: "sticky",
  zIndex: 1,
  display: "flex",
  flexShrink: 0,
  boxSizing: "border-box",
};

interface GridTotalsProps {
  totals: TotalCell[];
  columns: GridColumn<BaseFieldDef>[];
  lead: number;
  groupWidth?: number;
  trail: number;
  totalWidth: number | string;
  paint: LayoutPaint | null;
}

interface TotalColumnCellProps {
  column: GridColumn<BaseFieldDef>;
  cell: TotalCell | undefined;
  pinStart: number;
  labelled: boolean;
  display: CellPlacement["display"];
  paint: LayoutPaint | null;
}

function TotalColumnContent({
  cell,
  labelled,
}: Pick<TotalColumnCellProps, "cell" | "labelled">) {
  const format = useFormat();
  if (cell?.reason) {
    return (
      <bdi className="qg-muted" data-total-unavailable aria-hidden="true">
        —
      </bdi>
    );
  }
  if (cell?.value) {
    return <TotalCellValue cell={cell} />;
  }
  if (cell) {
    return null;
  }
  if (labelled) {
    return <bdi className="qg-total-label">{format("total-row")}</bdi>;
  }
  return null;
}

export function TotalColumnCell({
  column,
  cell,
  pinStart,
  labelled,
  display,
  paint,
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
      aria-description={cell?.reason ?? undefined}
      style={{
        flexShrink: 0,
        boxSizing: "border-box",
        ...columnStyle(column, { pinStart, zIndex: 1, display }, paint),
      }}
    >
      <TotalColumnContent cell={cell} labelled={labelled} />
    </div>
  );
}

interface LeadCellsProps {
  lead: number;
}

export function LeadCells({ lead }: LeadCellsProps) {
  const rail = lead - SELECT_COLUMN_WIDTH;
  return (
    <>
      <div
        className="qg-cell qg-select-cell"
        role="gridcell"
        style={{
          ...STICKY_CELL_STYLE,
          insetInlineStart: 0,
          width: SELECT_COLUMN_WIDTH,
        }}
      />
      {rail > 0 ? (
        <div
          className="qg-cell qg-reorder-cell"
          role="gridcell"
          style={{
            ...STICKY_CELL_STYLE,
            insetInlineStart: SELECT_COLUMN_WIDTH,
            width: rail,
          }}
        />
      ) : null}
    </>
  );
}

interface GroupSpacerProps {
  lead: number;
  width: number;
}

export function GroupSpacer({ lead, width }: GroupSpacerProps) {
  if (width === 0) {
    return null;
  }
  return (
    <div
      className="qg-cell qg-group-lead-cell"
      role="gridcell"
      data-group-cell=""
      style={{ ...STICKY_CELL_STYLE, insetInlineStart: lead, width }}
    />
  );
}

export function TrailCell({ width }: { width: number }) {
  if (width === 0) {
    return null;
  }
  return (
    <div
      className="qg-cell qg-actions-cell"
      role="gridcell"
      style={{
        ...STICKY_CELL_STYLE,
        insetInlineEnd: 0,
        width,
        order: TRAIL_ORDER,
      }}
    />
  );
}

interface GridTotalCaptionProps {
  totals: TotalCell[];
  hidden: TotalCell[];
  paint: LayoutPaint | null;
}

// Each hidden total holds the caption's height itself, so before hydration a total the saved layout shows collapses the caption with no shift.
function GridTotalCaption({ totals, hidden, paint }: GridTotalCaptionProps) {
  const reasons = listTotalReasons(totals).length > 0;
  if (hidden.length === 0 && !reasons) {
    return null;
  }
  return (
    <div
      className="qg-total-caption"
      data-part="grid-total-caption"
      style={{
        position: "sticky",
        insetInlineStart: 0,
        display: "flex",
        alignItems: "center",
        width: "fit-content",
        height: reasons ? TOTAL_CAPTION_HEIGHT : undefined,
      }}
    >
      {hidden.map((cell) => (
        <span
          key={cell.field.key}
          style={{
            display: hiddenTotalDisplay(cell.field.key, paint),
            alignItems: "center",
            height: TOTAL_CAPTION_HEIGHT,
          }}
        >
          <TotalCellView cell={cell} />
        </span>
      ))}
      <TotalCaption totals={totals} />
    </div>
  );
}

export function GridTotals({
  totals,
  columns,
  lead,
  groupWidth = 0,
  trail,
  totalWidth,
  paint,
}: GridTotalsProps) {
  const format = useFormat();
  if (totals.length === 0) {
    return null;
  }
  const byKey = new Map(totals.map((cell) => [cell.field.key, cell]));
  const shown = new Set(columns.map((column) => column.field.key));
  const hidden = paint
    ? totals
    : totals.filter((cell) => !shown.has(cell.field.key));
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
        aria-label={format("total-row")}
        style={{ display: "flex", height: TOTAL_ROW_HEIGHT }}
      >
        <LeadCells lead={lead} />
        <GroupSpacer lead={lead} width={groupWidth} />
        {columns.map((column, index) => (
          <TotalColumnCell
            key={column.field.key}
            column={column}
            cell={byKey.get(column.field.key)}
            pinStart={lead + groupWidth}
            labelled={index === 0 && !byKey.has(column.field.key)}
            display="flex"
            paint={paint}
          />
        ))}
        <TrailCell width={trail} />
      </div>
      <GridTotalCaption totals={totals} hidden={hidden} paint={paint} />
    </div>
  );
}
