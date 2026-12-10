"use client";

import { useEffect } from "react";

import {
  createLocalStoragePersistence,
  GRID_DISPLAYS,
  type GridDisplay,
} from "@kikstart/filter-grid";
import { useFilterGridActions } from "@kikstart/filter-grid-react";

const PHONE_QUERY = "(max-width: 640px)";

function getPickStore() {
  return createLocalStoragePersistence<GridDisplay>(
    `filter-grid-demo:${window.location.pathname}:layout`,
  );
}

function isGridDisplay(value: unknown): value is GridDisplay {
  return GRID_DISPLAYS.some((layout) => layout === value);
}

// A layout the user picks is remembered, because Table is the default and leaves no `layout` in the URL to say it was chosen.
export function savePickedLayout(layout: GridDisplay) {
  void getPickStore().save(layout);
}

interface PhoneDefaultLayoutProps {
  layout: GridDisplay;
}

export function PhoneDefaultLayout({ layout }: PhoneDefaultLayoutProps) {
  const { setDisplay } = useFilterGridActions();
  useEffect(() => {
    const inUrl = new URLSearchParams(window.location.search).has("layout");
    const picked = getPickStore().load();
    if (inUrl || !matchMedia(PHONE_QUERY).matches) {
      return;
    }
    setDisplay(isGridDisplay(picked) ? picked : layout, "replace");
  }, [setDisplay, layout]);
  return null;
}
