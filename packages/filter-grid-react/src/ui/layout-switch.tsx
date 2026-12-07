"use client";

import {
  SegmentedControl,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";

import type { GridLayout } from "@kikstart/filter-grid";

import { useFilterGridActions } from "../provider/filter-grid-context.tsx";
import { useEditLock, useGridLayout } from "../provider/filter-grid-hooks.ts";
import { useFormat } from "./messages.tsx";
import { MountedIndicator } from "./mounted-indicator.tsx";

export interface LayoutOption {
  layout: GridLayout;
  label: string;
}

export interface LayoutSwitchProps {
  layouts: LayoutOption[];
  onPick?: (layout: GridLayout) => void;
}

export function LayoutSwitch({ layouts, onPick }: LayoutSwitchProps) {
  const format = useFormat();
  const { setLayout } = useFilterGridActions();
  const value = useGridLayout();
  const reason = useEditLock();
  const disabled = reason !== null;
  return (
    <SegmentedControl
      aria-label={format("layout")}
      aria-description={disabled ? reason : undefined}
      data-part="layout-switch"
      value={value}
      onValueChange={(next: string | null) => {
        const option = layouts.find((item) => item.layout === next);
        if (option) {
          setLayout(option.layout);
          onPick?.(option.layout);
        }
      }}
    >
      <MountedIndicator />
      {layouts.map(({ layout, label }) => (
        <SegmentedControlItem
          key={layout}
          value={layout}
          data-layout={layout}
          disabled={disabled && layout !== value}
        >
          {label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}
