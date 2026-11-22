"use client";

import { SegmentedControlIndicator } from "@ui-sdk/react/segmented-control";
import { useSyncExternalStore } from "react";

function subscribeNothing() {
  return () => {};
}

export function SegmentedIndicator() {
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
