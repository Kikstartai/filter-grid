"use client";

import {
  SegmentedControl,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";

import {
  useFilterGridActions,
  useFilterGridMeta,
} from "../provider/filter-grid-context.tsx";
import {
  useAvailabilityState,
  useQueryState,
} from "../provider/filter-grid-hooks.ts";
import { FieldFrame } from "./field-frame.tsx";
import { useFormat } from "./messages.tsx";
import { MountedIndicator } from "./mounted-indicator.tsx";

export function CombineToggle() {
  const { source } = useFilterGridMeta();
  if (!source.capabilities.combineOr) {
    return null;
  }
  return <CombineControl />;
}

function CombineControl() {
  const format = useFormat();
  const { combine: value } = useQueryState();
  const { dispatch } = useFilterGridActions();
  const { available, reason } = useAvailabilityState({ type: "combine" });
  const disabled = !available;
  return (
    <FieldFrame
      name="combine"
      type="combine"
      label={format("match-mode")}
      disabled={disabled}
      reason={reason}
    >
      <SegmentedControl
        aria-label={format("match-mode")}
        aria-description={disabled ? (reason ?? undefined) : undefined}
        data-filter="combine"
        value={value}
        onValueChange={(next: string | null) => {
          if (next === "and" || next === "or") {
            dispatch({ type: "setCombine", combine: next });
          }
        }}
      >
        <MountedIndicator />
        <SegmentedControlItem value="and" data-combine="and">
          {format("match-all")}
        </SegmentedControlItem>
        <SegmentedControlItem
          value="or"
          data-combine="or"
          disabled={disabled && value !== "or"}
        >
          {format("match-any")}
        </SegmentedControlItem>
      </SegmentedControl>
    </FieldFrame>
  );
}
