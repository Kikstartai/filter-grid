"use client";

import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";

import type { ControlState } from "./fields.ts";
import { useMessages } from "./messages.tsx";
import { useMounted } from "./use-mounted.ts";

export interface LayoutOption<V extends string = string> {
  layout: V;
  label: string;
}

export interface LayoutSwitchProps<
  V extends string = string,
> extends ControlState {
  layouts: LayoutOption<V>[];
  value: V;
  onValueChange: (layout: V) => void;
}

function LayoutSwitchIndicator() {
  // The indicator is measured in the browser, so one in the server HTML would jump to its item on hydration.
  const mounted = useMounted();
  if (!mounted) {
    return null;
  }
  return <SegmentedControlIndicator />;
}

export function LayoutSwitch<V extends string = string>({
  layouts,
  value,
  onValueChange,
  disabled,
  reason,
}: LayoutSwitchProps<V>) {
  const messages = useMessages();
  return (
    <SegmentedControl
      aria-label={messages.layout}
      aria-description={disabled ? (reason ?? undefined) : undefined}
      data-part="layout-switch"
      value={value}
      onValueChange={(next: string | null) => {
        const option = layouts.find((item) => item.layout === next);
        if (option) {
          onValueChange(option.layout);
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
