"use client";

import {
  SegmentedControl,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";

import type { CSSProperties } from "react";

import type { GridViewType } from "@kikstart/filter-grid";

import {
  useFilterGridActions,
  useFilterGridMeta,
  useFilterGridState,
} from "../provider/filter-grid-context.tsx";
import { useEditLock, useGridViewType } from "../provider/filter-grid-hooks.ts";
import { readGridVariable } from "./layout-paint.ts";
import { useFormat } from "./messages.tsx";
import { MountedIndicator } from "./mounted-indicator.tsx";

export interface ViewTypeOption {
  viewType: GridViewType;
  label: string;
}

export interface ViewTypeSwitchProps {
  viewTypes: ViewTypeOption[];
  onViewTypeChange?: (viewType: GridViewType) => void;
}

export function ViewTypeSwitch({
  viewTypes,
  onViewTypeChange,
}: ViewTypeSwitchProps) {
  const format = useFormat();
  const { setViewType } = useFilterGridActions();
  const { query } = useFilterGridState();
  const { def } = useFilterGridMeta();
  const value = useGridViewType();
  const reason = useEditLock();
  const disabled = reason !== null;
  return (
    <SegmentedControl
      aria-label={format("viewType")}
      aria-description={disabled ? reason : undefined}
      data-part="view-type-switch"
      style={{
        visibility: readGridVariable(
          def.id,
          "switch",
          "visible",
        ) as CSSProperties["visibility"],
      }}
      value={value}
      onValueChange={(next: string | null) => {
        const option = viewTypes.find((item) => item.viewType === next);
        if (!option) {
          return;
        }
        const previous = query.getViewType();
        setViewType(option.viewType);
        if (query.getViewType() !== previous) {
          onViewTypeChange?.(option.viewType);
        }
      }}
    >
      <MountedIndicator />
      {viewTypes.map(({ viewType, label }) => (
        <SegmentedControlItem
          key={viewType}
          value={viewType}
          data-view-type={viewType}
          disabled={disabled && viewType !== value}
        >
          {label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}
