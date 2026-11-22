"use client";

import { useState, useSyncExternalStore } from "react";

import { CardList } from "@kikstart/query-grid-react/ui";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";

const COLUMN_CHOICES = [1, 2, 3, 4];

interface DemoCardListProps {
  titleField: string;
  badgeField: string;
  maxColumns?: number;
}

function subscribeNothing(): () => void {
  return () => undefined;
}

function ColumnsIndicator() {
  // The indicator is measured in the browser, so one in the server HTML would jump to its item on hydration.
  const mounted = useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  );
  if (!mounted) {
    return null;
  }
  return <SegmentedControlIndicator />;
}

export function DemoCardList({
  titleField,
  badgeField,
  maxColumns = 4,
}: DemoCardListProps) {
  const [columns, setColumns] = useState(maxColumns);
  return (
    <div className="demo-card-list">
      <div className="demo-card-columns">
        <span id="demo-card-columns-label">Max cards per row</span>
        <SegmentedControl
          aria-labelledby="demo-card-columns-label"
          data-part="card-columns"
          value={String(columns)}
          onValueChange={(next: string | null) => {
            const chosen = Number(next);
            if (COLUMN_CHOICES.includes(chosen)) {
              setColumns(chosen);
            }
          }}
        >
          <ColumnsIndicator />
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
      <CardList
        titleField={titleField}
        badgeField={badgeField}
        maxColumns={columns}
      />
    </div>
  );
}
