"use client";

import { createContext, use, type ReactNode } from "react";

import type { FilterType } from "@kikstart/filter-grid";

import type { ControlState } from "./fields.ts";

export interface FieldFrameProps extends ControlState {
  name: string;
  type: FilterType | "sort" | "search" | "combine" | "group";
  label: string;
  children: ReactNode;
}

export const ReasonDisplayContext = createContext(false);

export interface ReachableState {
  disabled?: boolean;
  readOnly?: boolean;
  "aria-disabled"?: true;
  "aria-description"?: string;
}

// A disabled control leaves the tab order, so one with a reason stays focusable as read-only and carries the reason as its description, for the keyboard and a screen reader alike.
export function toReachableState(
  disabled: boolean | undefined,
  reason: string | null | undefined,
): ReachableState {
  if (!disabled || !reason) {
    return { disabled };
  }
  return { readOnly: true, "aria-disabled": true, "aria-description": reason };
}

export function FieldReason({ reason }: Pick<ControlState, "reason">) {
  const shown = use(ReasonDisplayContext);
  if (!shown || !reason) {
    return null;
  }
  return (
    <p className="qg-field-reason" data-field-reason>
      <bdi>{reason}</bdi>
    </p>
  );
}

export function FieldFrame({
  name,
  type,
  label,
  disabled,
  reason,
  children,
}: FieldFrameProps) {
  return (
    <div
      className="qg-field"
      data-field={name}
      data-type={type}
      data-unavailable={disabled ? "" : undefined}
      title={reason ?? undefined}
    >
      <span className="qg-field-label">{label}</span>
      <div className="qg-field-control">{children}</div>
      <FieldReason reason={reason} />
    </div>
  );
}
