"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useGridDisplay } from "@kikstart/filter-grid-react";
import { CardList, DataGrid } from "@kikstart/filter-grid-react/ui";

import { createDemoRowFeatures } from "@/lib/demo-row-features";

import { CATALOG_GRID_DEF, toCatalogHref } from "../catalog-grid-def";
import { CatalogCard } from "./catalog-card";

function CatalogCards() {
  const router = useRouter();
  const [note, setNote] = useState("");
  const features = createDemoRowFeatures(CATALOG_GRID_DEF, "name", setNote, {
    rowHref: toCatalogHref,
    navigate: (href) => router.push(href),
  });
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
  const layout = useGridDisplay();
  if (layout === "list") {
    return <CatalogCards />;
  }
  return <DataGrid rowHref={toCatalogHref} />;
}
