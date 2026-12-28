"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";

import {
  CardList,
  DataGrid,
  RowList,
  type RowIconProps,
} from "@kikstart/filter-grid-react/ui";

import { createDemoRowFeatures } from "@/lib/demo-row-features";

import { CATALOG_GRID_DEF, toCatalogHref } from "../catalog-grid-def";
import { CatalogCard, CatalogSwatch } from "./catalog-card";

type RowFeatures = ReturnType<typeof createDemoRowFeatures>;

interface CatalogRowsProps {
  children: (features: RowFeatures) => ReactNode;
}

function CatalogRows({ children }: CatalogRowsProps) {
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
      {children(features)}
    </div>
  );
}

function CatalogIcon({ row }: RowIconProps) {
  return <CatalogSwatch row={row} small />;
}

export function CatalogTable() {
  return <DataGrid rowHref={toCatalogHref} />;
}

export function CatalogList() {
  return (
    <CatalogRows>
      {(features) => (
        <RowList
          {...features}
          titleField="name"
          endFields={["category", "price"]}
          icon={CatalogIcon}
        />
      )}
    </CatalogRows>
  );
}

export function CatalogCards() {
  return (
    <CatalogRows>
      {(features) => (
        <CardList
          {...features}
          titleField="name"
          card={CatalogCard}
          maxColumns={3}
        />
      )}
    </CatalogRows>
  );
}
