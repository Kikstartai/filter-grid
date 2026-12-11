"use client";

import { useEffect } from "react";

import {
  GRID_VIEW_TYPES,
  getViewTypeUrlName,
  type GridViewType,
} from "@kikstart/filter-grid";
import { useFilterGridActions } from "@kikstart/filter-grid-react";

const PHONE_QUERY = "(max-width: 640px)";

function getPickKey(): string {
  return `filter-grid-demo:${window.location.pathname}:view-type`;
}

function readPicked(): unknown {
  try {
    return JSON.parse(window.localStorage.getItem(getPickKey()) ?? "null");
  } catch {
    return null;
  }
}

function isGridViewType(value: unknown): value is GridViewType {
  return GRID_VIEW_TYPES.some((viewType) => viewType === value);
}

// A view type the user picks is remembered, because Table is the default and leaves no `view-type` in the URL to say it was chosen.
export function savePickedViewType(viewType: GridViewType) {
  try {
    window.localStorage.setItem(getPickKey(), JSON.stringify(viewType));
  } catch {
    return;
  }
}

interface PhoneDefaultViewTypeProps {
  viewType: GridViewType;
}

export function PhoneDefaultViewType({ viewType }: PhoneDefaultViewTypeProps) {
  const { setViewType } = useFilterGridActions();
  useEffect(() => {
    const inUrl = new URLSearchParams(window.location.search).has(
      getViewTypeUrlName(""),
    );
    const picked = readPicked();
    if (inUrl || !matchMedia(PHONE_QUERY).matches) {
      return;
    }
    setViewType(isGridViewType(picked) ? picked : viewType, "replace");
  }, [setViewType, viewType]);
  return null;
}
