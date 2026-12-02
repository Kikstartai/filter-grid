"use client";

import { useEffect } from "react";

import type { GridView } from "@kikstart/filter-grid";
import { useFilterGridActions } from "@kikstart/filter-grid-react";

const PHONE_QUERY = "(max-width: 640px)";

interface PhoneDefaultViewProps {
  view: GridView;
}

export function PhoneDefaultView({ view }: PhoneDefaultViewProps) {
  const { setView } = useFilterGridActions();
  useEffect(() => {
    const chosen = new URLSearchParams(window.location.search).has("view");
    if (chosen || !matchMedia(PHONE_QUERY).matches) {
      return;
    }
    setView(view, "replace");
  }, [setView, view]);
  return null;
}
