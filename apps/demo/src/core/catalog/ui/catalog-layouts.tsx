"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useGridLayout } from "@kikstart/filter-grid-react";
import type { GridRow } from "@kikstart/filter-grid";
import { CardList, DataGrid } from "@kikstart/filter-grid-react/ui";

import { createDemoRowFeatures } from "@/lib/demo-row-features";

import { CATALOG_GRID_DEF } from "../catalog-grid-def";
import { CatalogCard } from "./catalog-card";

function toCatalogHref(row: GridRow): string {
  return `/components/${String(row.id)}`;
}

function CatalogCards() {
  const router = useRouter();
  const [note, setNote] = useState("");
  const { rowLabel, rowActions, onRowAction, selectionActions } =
    createDemoRowFeatures(CATALOG_GRID_DEF, "name", setNote);
  return (
    <div className="demo-layout">
      <output className="grid-note" data-grid-note>
        {note}
      </output>
      <CardList
        rowLabel={rowLabel}
        rowHref={toCatalogHref}
        rowActions={rowActions}
        onRowAction={(value: string, row: GridRow) =>
          value === "open"
            ? router.push(toCatalogHref(row))
            : onRowAction(value, row)
        }
        selectionActions={selectionActions}
        titleField="name"
        card={CatalogCard}
        maxColumns={3}
      />
    </div>
  );
}

export function CatalogLayouts() {
  const layout = useGridLayout();
  if (layout === "list") {
    return <CatalogCards />;
  }
  return <DataGrid rowHref={toCatalogHref} />;
}
