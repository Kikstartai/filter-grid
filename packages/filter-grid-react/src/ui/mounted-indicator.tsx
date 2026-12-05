"use client";

import { SegmentedControlIndicator } from "@ui-sdk/react/segmented-control";

import { useMounted } from "./use-mounted.ts";

export function MountedIndicator() {
  // The indicator is measured in the browser, so one in the server HTML would jump to its item on hydration.
  const mounted = useMounted();
  if (!mounted) {
    return null;
  }
  return <SegmentedControlIndicator />;
}
