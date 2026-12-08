"use client";

import type { CSSProperties } from "react";

import { useFilterGridMeta } from "../provider/filter-grid-context.tsx";
import { readGridVariable } from "./layout-paint.ts";
import { LoadingDots } from "./loading-dots.tsx";
import { useFormat } from "./messages.tsx";
import { FILL_COLUMN_STYLE } from "./part-props.ts";

export function framedLayoutStyle(id: string): CSSProperties {
  return {
    ...FILL_COLUMN_STYLE,
    display: readGridVariable(id, "frame", "flex"),
  };
}

// While the layout script has seen another layout in the address, the static frame gives way to this until hydration renders that layout.
export function PendingLayout() {
  const { def } = useFilterGridMeta();
  const format = useFormat();
  return (
    <div
      className="qg-notice-loading"
      data-pending-layout
      style={{ display: readGridVariable(def.id, "pending", "none") }}
    >
      <LoadingDots label={format("loading")} />
    </div>
  );
}
