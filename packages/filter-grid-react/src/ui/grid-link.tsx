"use client";

import {
  createContext,
  use,
  type ComponentType,
  type MouseEvent,
  type ReactNode,
} from "react";

export interface GridLinkProps {
  href: string;
  className?: string;
  tabIndex?: number;
  "data-row-open"?: string;
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
  children?: ReactNode;
}

export type GridLink = ComponentType<GridLinkProps>;

function PlainLink(props: GridLinkProps) {
  return <a {...props} />;
}

const GridLinkContext = createContext<GridLink>(PlainLink);

interface GridLinkProviderProps {
  link?: GridLink;
  children: ReactNode;
}

export function GridLinkProvider({ link, children }: GridLinkProviderProps) {
  return (
    <GridLinkContext value={link ?? PlainLink}>{children}</GridLinkContext>
  );
}

export function useGridLink(): GridLink {
  return use(GridLinkContext);
}
