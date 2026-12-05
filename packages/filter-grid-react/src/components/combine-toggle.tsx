"use client";

import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";

import type { Combinator } from "@kikstart/filter-grid";

import { FieldFrame } from "./field-frame.tsx";
import type { ControlState } from "./fields.ts";
import { useFormat } from "./messages.tsx";
import { useMounted } from "./use-mounted.ts";

export interface CombineToggleProps extends ControlState {
  value: Combinator;
  onValueChange: (combine: Combinator) => void;
}

function CombineIndicator() {
  // The indicator is measured in the browser, so one in the server HTML would jump to its item on hydration.
  const mounted = useMounted();
  if (!mounted) {
    return null;
  }
  return <SegmentedControlIndicator />;
}

export function CombineToggle({
  value,
  onValueChange,
  disabled,
  reason,
}: CombineToggleProps) {
  const format = useFormat();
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
            onValueChange(next);
          }
        }}
      >
        <CombineIndicator />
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
