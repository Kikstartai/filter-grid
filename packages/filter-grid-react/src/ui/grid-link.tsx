import type { ComponentType, MouseEvent, ReactNode } from "react";

export interface GridLinkProps {
  href: string;
  className?: string;
  tabIndex?: number;
  "data-row-open"?: string;
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
  children?: ReactNode;
}

export type GridLink = ComponentType<GridLinkProps>;

export function PlainLink(props: GridLinkProps) {
  return <a {...props} />;
}
