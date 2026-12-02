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
    // The grid starts writing the URL in its own mount effect, which runs after this one, so the switch waits a task.
    const timer = setTimeout(() => setView(view, "replace"));
    return () => clearTimeout(timer);
  }, [setView, view]);
  return null;
}
