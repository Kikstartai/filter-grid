"use client";

import { useEffect } from "react";

import {
  PERSISTED_LAYOUT_SCRIPT,
  type BaseGridDef,
  type LayoutField,
  type LayoutPart,
  type LayoutPlan,
  type LayoutUrl,
} from "@kikstart/filter-grid";

import { useMounted } from "./use-mounted.ts";

let nonceWarned = false;

function toLayoutField({
  key,
  label,
  width,
  hidden,
  pinned,
}: LayoutField): LayoutField {
  return { key, label, width, hidden, pinned };
}

export function createLayoutPlan(
  def: BaseGridDef,
  parts: LayoutPart[],
  url: LayoutUrl | null,
): LayoutPlan {
  return { id: def.id, fields: def.fields.map(toLayoutField), parts, url };
}

function hasNoncedScript(): boolean {
  return Array.from(document.scripts).some((script) => script.nonce !== "");
}

export function warnMissingNonce(nonce: string | undefined): void {
  if (process.env.NODE_ENV === "production" || nonce || nonceWarned) {
    return;
  }
  if (hasNoncedScript()) {
    nonceWarned = true;
    console.warn(
      "filter-grid: this page's scripts carry a nonce, so pass it to the FilterGridProvider `nonce` prop; without it the saved-layout script is blocked by the content security policy.",
    );
  }
}

export interface LayoutScriptProps {
  plan: LayoutPlan;
  nonce?: string;
}

// React warns about a script it renders on the client, so the script is in the server's HTML and hydration only.
export function LayoutScript({ plan, nonce }: LayoutScriptProps) {
  const server = !useMounted();
  useEffect(() => {
    warnMissingNonce(nonce);
  }, [nonce]);
  if (!server || (plan.parts.length === 0 && plan.url === null)) {
    return null;
  }
  return (
    <script
      nonce={nonce}
      data-filter-grid={JSON.stringify(plan)}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: PERSISTED_LAYOUT_SCRIPT }}
    />
  );
}
