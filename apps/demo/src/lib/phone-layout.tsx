"use client";

import { useEffect } from "react";

import {
  createLocalStoragePersistence,
  GRID_LAYOUTS,
  type GridLayout,
} from "@kikstart/filter-grid";
import { useFilterGridActions } from "@kikstart/filter-grid-react";

const PHONE_QUERY = "(max-width: 640px)";

function getPickStore() {
  return createLocalStoragePersistence<GridLayout>(
    `filter-grid-demo:${window.location.pathname}:layout`,
  );
}

function isGridLayout(value: unknown): value is GridLayout {
  return GRID_LAYOUTS.some((layout) => layout === value);
}

export function savePhoneLayoutPick(layout: GridLayout): void {
  void getPickStore().save(layout);
}

interface PhoneDefaultLayoutProps {
  layout: GridLayout;
}

// The layout switch saves the user's pick, because Table is the default and leaves no `layout` in the URL to say it was chosen.
export function PhoneDefaultLayout({ layout }: PhoneDefaultLayoutProps) {
  const { setLayout } = useFilterGridActions();
  useEffect(() => {
    const inUrl = new URLSearchParams(window.location.search).has("layout");
    const picked = getPickStore().load();
    if (inUrl || !matchMedia(PHONE_QUERY).matches) {
      return;
    }
    setLayout(isGridLayout(picked) ? picked : layout, "replace");
  }, [setLayout, layout]);
  return null;
}
