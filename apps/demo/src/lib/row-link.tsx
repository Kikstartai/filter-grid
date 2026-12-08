"use client";

import type { GridLinkProps } from "@kikstart/filter-grid-react";
import Link from "next/link";

export function RowLink(props: GridLinkProps) {
  return <Link {...props} prefetch={false} />;
}
