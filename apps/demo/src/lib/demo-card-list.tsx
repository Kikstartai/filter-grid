"use client";

import { useId, useState } from "react";

import { CardList, type CardListProps } from "@kikstart/filter-grid-react/ui";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";

import { SegmentedIndicator } from "./segmented-indicator";

const COLUMN_CHOICES = [1, 2, 3, 4];

export function DemoCardList({ maxColumns = 4, ...props }: CardListProps) {
  const [columns, setColumns] = useState(maxColumns);
  const labelId = useId();
  return (
    <div className="demo-card-list">
      <div className="demo-card-columns">
        <span id={labelId}>Max cards per row</span>
        <SegmentedControl
          aria-labelledby={labelId}
          data-part="card-columns"
          value={String(columns)}
          onValueChange={(next: string | null) => {
            const chosen = Number(next);
            if (COLUMN_CHOICES.includes(chosen)) {
              setColumns(chosen);
            }
          }}
        >
          <SegmentedIndicator />
          {COLUMN_CHOICES.map((choice) => (
            <SegmentedControlItem
              key={choice}
              value={String(choice)}
              data-columns-choice={choice}
            >
              {choice}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      </div>
      <CardList {...props} maxColumns={columns} />
    </div>
  );
}
