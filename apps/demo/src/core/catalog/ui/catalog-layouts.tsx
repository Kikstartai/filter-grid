"use client";

import { useState } from "react";

import { useGridLayout } from "@kikstart/filter-grid-react";
import { CardList, DataGrid } from "@kikstart/filter-grid-react/ui";

import { createDemoRowFeatures } from "@/lib/demo-row-features";

import { CATALOG_GRID_DEF } from "../catalog-grid-def";
import { CatalogCard } from "./catalog-card";

function CatalogCards() {
  const [note, setNote] = useState("");
  const features = createDemoRowFeatures(CATALOG_GRID_DEF, "name", setNote);
  return (
    <div className="demo-layout">
      <output className="grid-note" data-grid-note>
        {note}
      </output>
      <CardList
        {...features}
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
  return <DataGrid />;
}
