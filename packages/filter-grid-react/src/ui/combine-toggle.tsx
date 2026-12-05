"use client";

import {
  SegmentedControl,
  SegmentedControlIndicator,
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
import { useMounted } from "./use-mounted.ts";

function CombineIndicator() {
  // The indicator is measured in the browser, so one in the server HTML would jump to its item on hydration.
  const mounted = useMounted();
  if (!mounted) {
    return null;
  }
  return <SegmentedControlIndicator />;
}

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
