"use client";

import {
  SegmentedControl,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";

import type { CSSProperties } from "react";

import type { GridDisplay } from "@kikstart/filter-grid";

import {
  useFilterGridActions,
  useFilterGridMeta,
  useFilterGridState,
} from "../provider/filter-grid-context.tsx";
import { useEditLock, useGridDisplay } from "../provider/filter-grid-hooks.ts";
import { readViewVariable } from "./layout-paint.ts";
import { useFormat } from "./messages.tsx";
import { MountedIndicator } from "./mounted-indicator.tsx";

export interface LayoutOption {
  display: GridDisplay;
  label: string;
}

export interface LayoutSwitchProps {
  layouts: LayoutOption[];
  onDisplayChange?: (display: GridDisplay) => void;
}

export function LayoutSwitch({ layouts, onDisplayChange }: LayoutSwitchProps) {
  const format = useFormat();
  const { setDisplay } = useFilterGridActions();
  const { query } = useFilterGridState();
  const { urlPrefix } = useFilterGridMeta();
  const value = useGridDisplay();
  const reason = useEditLock();
  const disabled = reason !== null;
  return (
    <SegmentedControl
      aria-label={format("layout")}
      aria-description={disabled ? reason : undefined}
      data-part="layout-switch"
      style={{
        visibility: readViewVariable(
          urlPrefix,
          value,
          "switch",
          "visible",
        ) as CSSProperties["visibility"],
      }}
      value={value}
      onValueChange={(next: string | null) => {
        const option = layouts.find((item) => item.display === next);
        if (!option) {
          return;
        }
        const previous = query.getDisplay();
        setDisplay(option.display);
        if (query.getDisplay() !== previous) {
          onDisplayChange?.(option.display);
        }
      }}
    >
      <MountedIndicator />
      {layouts.map(({ display, label }) => (
        <SegmentedControlItem
          key={display}
          value={display}
          data-layout={display}
          disabled={disabled && display !== value}
        >
          {label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}
