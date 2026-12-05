"use client";

import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";

import type { GridLayout } from "@kikstart/filter-grid";

import { useFilterGridActions } from "../provider/filter-grid-context.tsx";
import { useEditLock, useGridLayout } from "../provider/filter-grid-hooks.ts";
import { useFormat } from "./messages.tsx";
import { useMounted } from "./use-mounted.ts";

export interface LayoutOption {
  layout: GridLayout;
  label: string;
}

export interface LayoutSwitchProps {
  layouts: LayoutOption[];
}

function LayoutSwitchIndicator() {
  // The indicator is measured in the browser, so one in the server HTML would jump to its item on hydration.
  const mounted = useMounted();
  if (!mounted) {
    return null;
  }
  return <SegmentedControlIndicator />;
}

export function LayoutSwitch({ layouts }: LayoutSwitchProps) {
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
        }
      }}
    >
      <LayoutSwitchIndicator />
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
