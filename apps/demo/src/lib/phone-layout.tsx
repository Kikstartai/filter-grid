"use client";

import { useEffect, useRef } from "react";

import {
  createLocalStoragePersistence,
  GRID_LAYOUTS,
  type GridLayout,
} from "@kikstart/filter-grid";
import {
  useFilterGridActions,
  useGridLayout,
} from "@kikstart/filter-grid-react";

const PHONE_QUERY = "(max-width: 640px)";

function getPickStore() {
  return createLocalStoragePersistence<GridLayout>(
    `filter-grid-demo:${window.location.pathname}:layout`,
  );
}

function isGridLayout(value: unknown): value is GridLayout {
  return GRID_LAYOUTS.some((layout) => layout === value);
}

interface PhoneDefaultLayoutProps {
  layout: GridLayout;
}

// A layout the user picks is remembered, because Table is the default and leaves no `layout` in the URL to say it was chosen.
export function PhoneDefaultLayout({ layout }: PhoneDefaultLayoutProps) {
  const { setLayout } = useFilterGridActions();
  const current = useGridLayout();
  const applied = useRef<GridLayout>(current);
  useEffect(() => {
    if (applied.current === current) {
      return;
    }
    applied.current = current;
    void getPickStore().save(current);
  }, [current]);
  useEffect(() => {
    const inUrl = new URLSearchParams(window.location.search).has("layout");
    const picked = getPickStore().load();
    if (inUrl || !matchMedia(PHONE_QUERY).matches) {
      return;
    }
    const next = isGridLayout(picked) ? picked : layout;
    applied.current = next;
    setLayout(next, "replace");
  }, [setLayout, layout]);
  return null;
}
