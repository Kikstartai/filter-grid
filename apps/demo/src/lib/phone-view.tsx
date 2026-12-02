"use client";

import { useEffect } from "react";

import type { GridView } from "@kikstart/query-grid";
import { useQueryGridActions } from "@kikstart/query-grid-react";

const PHONE_QUERY = "(max-width: 640px)";

interface PhoneDefaultViewProps {
  view: GridView;
}

export function PhoneDefaultView({ view }: PhoneDefaultViewProps) {
  const { setView } = useQueryGridActions();
  useEffect(() => {
    const chosen = new URLSearchParams(window.location.search).has("view");
    if (chosen || !matchMedia(PHONE_QUERY).matches) {
      return;
    }
    setView(view, "replace");
  }, [setView, view]);
  return null;
}
