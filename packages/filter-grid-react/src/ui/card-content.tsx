"use client";

import type { ComponentType, ReactNode } from "react";

import {
  getFieldValue,
  type BaseFieldDef,
  type CardContent,
  type GridRow,
} from "@kikstart/filter-grid";
import { formatCell } from "@kikstart/filter-grid/messages";

import type { GridCells } from "./fields.ts";
import { useFormat, useValueFormat } from "./messages.tsx";
import { CardActions, RowOpen, type CardFeatures } from "./row-features.tsx";
import { RowCheck } from "./row-selection.tsx";

export const NO_CELLS: GridCells = {};

export interface GridCardProps {
  row: GridRow;
  title: ReactNode;
}

export type GridCard = ComponentType<GridCardProps>;

export function useIsBlank(): (field: BaseFieldDef, row: GridRow) => boolean {
  const format = useFormat();
  const view = useValueFormat();
  return (field, row) =>
    !formatCell(format, field, getFieldValue(field, row), view);
}

interface CardValueProps {
  field: BaseFieldDef;
  row: GridRow;
  cells: GridCells;
}

export function CardValue({ field, row, cells }: CardValueProps) {
  const format = useFormat();
  const view = useValueFormat();
  const value = getFieldValue(field, row);
  const cell = cells[field.key];
  if (cell) {
    return cell(value, row);
  }
  return <bdi>{formatCell(format, field, value, view)}</bdi>;
}

interface CardDetailsProps {
  row: GridRow;
  fields: BaseFieldDef[];
  cells: GridCells;
}

export function CardDetails({ row, fields, cells }: CardDetailsProps) {
  const isBlank = useIsBlank();
  const shown = fields.filter((field) => !isBlank(field, row));
  if (shown.length === 0) {
    return null;
  }
  return (
    <dl className="fg-card-details">
      {shown.map((field) => (
        <div key={field.key} className="fg-card-detail">
          <dt>
            <bdi>{field.label}:</bdi>
          </dt>
          <dd>
            <CardValue field={field} row={row} cells={cells} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

interface CardTitleProps {
  id: string;
  row: GridRow;
  features: CardFeatures;
  children: ReactNode;
}

export function CardTitle({ id, row, features, children }: CardTitleProps) {
  return (
    <RowOpen
      row={row}
      id={id}
      onRowOpen={features.onRowOpen}
      rowHref={features.rowHref}
    >
      {children}
    </RowOpen>
  );
}

interface CardBadgeProps {
  field: BaseFieldDef | null;
  row: GridRow;
  cells: GridCells;
}

export function CardBadge({ field, row, cells }: CardBadgeProps) {
  if (!field) {
    return null;
  }
  return (
    <span
      className="fg-badge"
      data-value={String(getFieldValue(field, row) ?? "")}
    >
      <CardValue field={field} row={row} cells={cells} />
    </span>
  );
}

interface CardFrameProps extends CardTitleProps {
  card: GridCard;
}

export function CustomCardFrame({
  id,
  row,
  card: AppCard,
  features,
  children,
}: CardFrameProps) {
  return (
    <>
      <div className="fg-card-head">
        <RowCheck id={id} readOrder={features.readOrder} />
        <CardActions id={id} row={row} features={features} />
      </div>
      <AppCard
        row={row}
        title={
          <CardTitle id={id} row={row} features={features}>
            {children}
          </CardTitle>
        }
      />
    </>
  );
}

export interface CardDrawingProps {
  id: string;
  row: GridRow;
  content: CardContent;
  cells: GridCells;
  features: CardFeatures;
}
