"use client";

import { useState } from "react";

import { CardList, type CardListProps } from "@kikstart/filter-grid-react/ui";

import { CardColumnsControl } from "./card-columns-control";

export function DemoCardList({ maxColumns = 4, ...props }: CardListProps) {
  const [columns, setColumns] = useState(maxColumns);
  return (
    <div className="demo-card-list">
      <CardColumnsControl columns={columns} onColumnsChange={setColumns} />
      <CardList {...props} maxColumns={columns} />
    </div>
  );
}
