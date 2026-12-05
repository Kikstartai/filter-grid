"use client";

import { useEffect } from "react";

import type { GridLayout } from "@kikstart/filter-grid";
import { useFilterGridActions } from "@kikstart/filter-grid-react";

const PHONE_QUERY = "(max-width: 640px)";

interface PhoneDefaultLayoutProps {
  layout: GridLayout;
}

export function PhoneDefaultLayout({ layout }: PhoneDefaultLayoutProps) {
  const { setLayout } = useFilterGridActions();
  useEffect(() => {
    const chosen = new URLSearchParams(window.location.search).has("layout");
    if (chosen || !matchMedia(PHONE_QUERY).matches) {
      return;
    }
    // A child's effect runs before the provider has read the address, so the layout waits until it has.
    queueMicrotask(() => setLayout(layout, "replace"));
  }, [setLayout, layout]);
  return null;
}
