"use client";

import type { HTMLAttributes } from "react";

import { useFilterGridMeta } from "../provider/filter-grid-context.tsx";
import { useGridDisplay } from "../provider/filter-grid-hooks.ts";
import { readViewVariable } from "./layout-paint.ts";
import { LoadingDots } from "./loading-dots.tsx";
import { useFormat } from "./messages.tsx";
import { FILL_COLUMN_STYLE } from "./part-props.ts";

export function LayoutFrame(props: HTMLAttributes<HTMLDivElement>) {
  const { urlPrefix } = useFilterGridMeta();
  const display = useGridDisplay();
  const format = useFormat();
  return (
    <>
      <div
        className="fg-notice-loading"
        data-pending-layout
        style={{
          display: readViewVariable(urlPrefix, display, "pending", "none"),
        }}
      >
        <LoadingDots label={format("loading")} />
      </div>
      <div
        {...props}
        style={{
          ...FILL_COLUMN_STYLE,
          display: readViewVariable(urlPrefix, display, "frame", "flex"),
        }}
      />
    </>
  );
}
