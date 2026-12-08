"use client";

import { useState } from "react";

import type { BaseGridDef } from "@kikstart/filter-grid";
import { CardList, type CardListProps } from "@kikstart/filter-grid-react/ui";

import { CardColumnsControl } from "./card-columns-control";
import { CardDefProvider } from "./demo-card";

type DemoCardListProps = CardListProps & { def: BaseGridDef };

export function DemoCardList({
  def,
  maxColumns = 4,
  ...props
}: DemoCardListProps) {
  const [columns, setColumns] = useState(maxColumns);
  return (
    <div className="demo-card-list">
      <CardColumnsControl columns={columns} onColumnsChange={setColumns} />
      <CardDefProvider def={def}>
        <CardList {...props} maxColumns={columns} />
      </CardDefProvider>
    </div>
  );
}
