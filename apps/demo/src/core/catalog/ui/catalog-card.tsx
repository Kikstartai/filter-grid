"use client";

import {
  getField,
  type BaseFieldDef,
  type GridRow,
} from "@kikstart/filter-grid";
import { formatCell } from "@kikstart/filter-grid/messages";
import { useFormat, useValueFormat } from "@kikstart/filter-grid-react";
import type { GridCardProps } from "@kikstart/filter-grid-react/ui";

import { CATALOG_GRID_DEF } from "../catalog-grid-def";

function getCatalogField(key: string): BaseFieldDef {
  const field = getField(CATALOG_GRID_DEF, key);
  if (!field) {
    throw new Error(`The catalog has no ${key} field`);
  }
  return field;
}

const CATEGORY = getCatalogField("category");
const PRICE = getCatalogField("price");
const STOCK = getCatalogField("stock");

interface CatalogSwatchProps {
  row: GridRow;
  small?: boolean;
}

export function CatalogSwatch({ row, small }: CatalogSwatchProps) {
  return (
    <span
      className="catalog-card-swatch"
      data-category={String(row.category)}
      data-small={small ? "" : undefined}
      aria-hidden
    >
      {String(row.name ?? "").slice(0, 1)}
    </span>
  );
}

export function CatalogCard({ row, title }: GridCardProps) {
  const format = useFormat();
  const view = useValueFormat();
  return (
    <div className="catalog-card" data-catalog-card={String(row.id)}>
      <CatalogSwatch row={row} />
      <div className="catalog-card-text">
        <p className="catalog-card-name">{title}</p>
        <p className="catalog-card-meta">
          <bdi>{formatCell(format, CATEGORY, row.category ?? null, view)}</bdi>
        </p>
      </div>
      <div className="catalog-card-figures">
        <strong data-catalog-price>
          <bdi>{formatCell(format, PRICE, row.price ?? null, view)}</bdi>
        </strong>
        <span className="catalog-card-meta">
          <bdi>{STOCK.label}:</bdi>{" "}
          <bdi>{formatCell(format, STOCK, row.stock ?? null, view)}</bdi>
        </span>
      </div>
    </div>
  );
}
