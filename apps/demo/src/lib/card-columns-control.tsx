"use client";

import { useId } from "react";

import {
  SegmentedControl,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";

import { SegmentedIndicator } from "./segmented-indicator";

export const COLUMN_CHOICES = [1, 2, 3, 4];

interface CardColumnsControlProps {
  columns: number;
  onColumnsChange: (columns: number) => void;
}

export function CardColumnsControl({
  columns,
  onColumnsChange,
}: CardColumnsControlProps) {
  const labelId = useId();
  return (
    <div className="demo-card-columns">
      <span id={labelId}>Cards per row, at most</span>
      <SegmentedControl
        aria-labelledby={labelId}
        data-part="card-columns"
        value={String(columns)}
        onValueChange={(next: string | null) => {
          const chosen = Number(next);
          if (COLUMN_CHOICES.includes(chosen)) {
            onColumnsChange(chosen);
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
  );
}
