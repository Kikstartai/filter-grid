"use client";

import { Button } from "@ui-sdk/react/button";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
  DrawerTrigger,
} from "@ui-sdk/react/drawer";
import type { ReactNode } from "react";

import { useFilterGridActions } from "../provider/filter-grid-context.tsx";
import { useEditLock, useFilterChips } from "../provider/filter-grid-hooks.ts";
import { ReasonDisplayContext } from "./field-frame.tsx";
import { DefaultFilters } from "./filter-bar.tsx";
import { SlidersIcon, XIcon } from "./icons.tsx";
import { useFormat } from "./messages.tsx";

export interface FilterSidebarProps {
  side?: "start" | "end";
  label?: string;
  children?: ReactNode;
}

export function FilterSidebar({
  side = "end",
  label,
  children,
}: FilterSidebarProps) {
  const format = useFormat();
  const { dispatch } = useFilterGridActions();
  const chips = useFilterChips();
  const reason = useEditLock();
  const activeCount = chips.filter(({ chip }) => chip.clear !== null).length;
  const title = label ?? format("filters");
  return (
    <Drawer side={side} modal={false} closeOnOutsidePress={false}>
      <DrawerTrigger
        data-part="filter-sidebar-trigger"
        data-active={activeCount > 0 ? "" : undefined}
      >
        <SlidersIcon />
        {title}
        <span className="qg-count-pill" data-sidebar-active={activeCount}>
          {activeCount}
        </span>
      </DrawerTrigger>
      <DrawerContent className="qg-drawer" data-part="filter-sidebar">
        <header className="qg-drawer-header">
          <DrawerTitle>{title}</DrawerTitle>
          <DrawerClose aria-label={format("close-filters")} data-sidebar-close>
            <XIcon />
          </DrawerClose>
        </header>
        <DrawerDescription>
          <bdi>{format("filters-description")}</bdi>
        </DrawerDescription>
        <div className="qg-drawer-body">
          <ReasonDisplayContext value={true}>
            {children ?? <DefaultFilters />}
          </ReasonDisplayContext>
        </div>
        <footer className="qg-drawer-footer">
          <Button
            data-sidebar-reset
            aria-description={
              activeCount === 0 ? undefined : (reason ?? undefined)
            }
            disabled={activeCount === 0 || reason !== null}
            focusableWhenDisabled={activeCount > 0}
            onClick={() => dispatch({ type: "reset" })}
          >
            {format("reset")}
          </Button>
          <DrawerClose data-variant="solid">{format("done")}</DrawerClose>
        </footer>
      </DrawerContent>
    </Drawer>
  );
}
