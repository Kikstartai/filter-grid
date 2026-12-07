"use client";

import { Button } from "@ui-sdk/react/button";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@ui-sdk/react/collapsible";
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerTitle,
  DrawerTrigger,
} from "@ui-sdk/react/drawer";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import {
  createContext,
  use,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import type { GridFilter } from "@kikstart/filter-grid";

import { useFilterGridActions } from "../provider/filter-grid-context.tsx";
import {
  useEditLock,
  useQueryState,
  useSidebarState,
} from "../provider/filter-grid-hooks.ts";
import { FieldFilter } from "./field-filter.tsx";
import { ReasonDisplayContext } from "./field-frame.tsx";
import { ChevronDownIcon, PlusIcon, SlidersIcon, XIcon } from "./icons.tsx";
import { useFormat } from "./messages.tsx";
import { useShownFilters, type ShownFilter } from "./use-shown-filters.ts";

export const SIDEBAR_WIDE_QUERY = "(min-width: 48rem)";

type SidebarMode = "panel" | "drawer";

const SidebarModeContext = createContext<SidebarMode>("panel");

function subscribeWide(listener: () => void): () => void {
  const media = window.matchMedia(SIDEBAR_WIDE_QUERY);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}

// The server and the first render draw the wide layout, so a page read without script shows the sidebar beside the content.
function useSidebarMode(): SidebarMode {
  const wide = useSyncExternalStore(
    subscribeWide,
    () => window.matchMedia(SIDEBAR_WIDE_QUERY).matches,
    () => true,
  );
  return wide ? "panel" : "drawer";
}

export interface FilterSidebarProps {
  defaultOpen?: boolean;
  children: ReactNode;
}

// Beside the content on a wide screen, pushing it over, its open state remembered; a drawer from the start edge below the breakpoint.
export function FilterSidebar({
  defaultOpen = true,
  children,
}: FilterSidebarProps) {
  const mode = useSidebarMode();
  const sidebar = useSidebarState();
  if (mode === "drawer") {
    return (
      <SidebarModeContext value="drawer">
        <Drawer side="start">{children}</Drawer>
      </SidebarModeContext>
    );
  }
  return (
    <SidebarModeContext value="panel">
      <Collapsible
        className="qg-sidebar-root"
        open={sidebar.open ?? defaultOpen}
        onOpenChange={(open: boolean) => sidebar.setOpen(open)}
      >
        {children}
      </Collapsible>
    </SidebarModeContext>
  );
}

function ToggleContent() {
  const format = useFormat();
  const query = useQueryState();
  const count = query.filters.length;
  return (
    <>
      <SlidersIcon />
      <bdi>{format("filters")}</bdi>
      <span
        className="qg-count-pill"
        data-sidebar-active={count}
        hidden={count === 0}
      >
        {count}
      </span>
    </>
  );
}

export function FilterSidebarToggle() {
  const format = useFormat();
  const mode = use(SidebarModeContext);
  const query = useQueryState();
  const label = format("filters-active", { count: query.filters.length });
  const active = query.filters.length > 0 ? "" : undefined;
  if (mode === "drawer") {
    return (
      <DrawerTrigger
        className="qg-toolbar-button"
        aria-label={label}
        data-part="filter-sidebar-trigger"
        data-active={active}
      >
        <ToggleContent />
      </DrawerTrigger>
    );
  }
  return (
    <CollapsibleTrigger
      className="qg-toolbar-button"
      aria-label={label}
      data-part="filter-sidebar-trigger"
      data-active={active}
    >
      <ToggleContent />
    </CollapsibleTrigger>
  );
}

interface SectionClearProps {
  shown: ShownFilter;
  onRemove: (shown: ShownFilter) => void;
  reason: string | null;
}

function SectionClear({ shown, onRemove, reason }: SectionClearProps) {
  const format = useFormat();
  const { filter, active } = shown;
  if (filter.required || !(active || filter.parked)) {
    return null;
  }
  return (
    <Button
      className="qg-pill-remove"
      aria-label={format(active ? "clear-filter" : "remove-filter", {
        label: filter.label,
      })}
      aria-description={reason ?? undefined}
      disabled={reason !== null}
      focusableWhenDisabled
      data-section-clear={filter.field}
      onClick={() => onRemove(shown)}
    >
      <XIcon size={12} />
    </Button>
  );
}

function SidebarSection(props: SectionClearProps) {
  const { filter, field, active } = props.shown;
  return (
    <Collapsible
      defaultOpen
      className="qg-sidebar-section"
      data-section={filter.field}
      data-active={active ? "" : undefined}
    >
      <div className="qg-sidebar-section-head">
        <CollapsibleTrigger
          className="qg-sidebar-section-trigger"
          data-section-toggle={filter.field}
        >
          <bdi>{filter.label}</bdi>
          <ChevronDownIcon size={12} />
        </CollapsibleTrigger>
        <SectionClear {...props} />
      </div>
      <CollapsiblePanel className="qg-sidebar-section-panel">
        <FieldFilter field={field} def={filter} />
      </CollapsiblePanel>
    </Collapsible>
  );
}

interface SidebarAddProps {
  parked: GridFilter[];
  reason: string | null;
  onAdd: (key: string) => void;
}

function SidebarAdd({ parked, reason, onAdd }: SidebarAddProps) {
  const format = useFormat();
  if (parked.length === 0) {
    return null;
  }
  return (
    <Menu onAction={onAdd}>
      <MenuTrigger
        className="qg-add-filter"
        disabled={reason !== null}
        focusableWhenDisabled
        aria-description={reason ?? undefined}
        data-part="sidebar-add"
      >
        <PlusIcon size={14} />
        <bdi>{format("add-filter")}</bdi>
      </MenuTrigger>
      <MenuContent align="start" data-part="sidebar-add-menu">
        {parked.map((filter) => (
          <MenuItem
            key={filter.field}
            value={filter.field}
            label={filter.label}
            data-add-filter={filter.field}
          >
            <bdi>{filter.label}</bdi>
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

interface SidebarClearProps {
  reason: string | null;
}

function SidebarClear({ reason }: SidebarClearProps) {
  const format = useFormat();
  const query = useQueryState();
  const { dispatch } = useFilterGridActions();
  if (query.filters.length === 0 && query.combine === "and") {
    return null;
  }
  return (
    <Button
      className="qg-pills-clear"
      data-variant="ghost"
      aria-description={reason ?? undefined}
      disabled={reason !== null}
      focusableWhenDisabled
      data-sidebar-clear
      onClick={() => dispatch({ type: "clearFilters" })}
    >
      <bdi>{format("clear-filters")}</bdi>
    </Button>
  );
}

interface SidebarTitleProps {
  mode: SidebarMode;
}

function SidebarTitle({ mode }: SidebarTitleProps) {
  const format = useFormat();
  if (mode === "drawer") {
    return (
      <DrawerTitle className="qg-sidebar-title">
        {format("filters")}
      </DrawerTitle>
    );
  }
  return <h2 className="qg-sidebar-title">{format("filters")}</h2>;
}

interface SidebarCloseProps {
  mode: SidebarMode;
}

function SidebarClose({ mode }: SidebarCloseProps) {
  const format = useFormat();
  if (mode !== "drawer") {
    return null;
  }
  return (
    <DrawerClose aria-label={format("close-filters")} data-sidebar-close>
      <XIcon />
    </DrawerClose>
  );
}

function SidebarBody({ mode }: SidebarTitleProps) {
  const reason = useEditLock();
  const { dispatch } = useFilterGridActions();
  const shownFilters = useShownFilters();
  const remove = ({ filter, active }: ShownFilter) => {
    if (filter.parked) {
      shownFilters.hide(filter.field);
      return;
    }
    if (active) {
      dispatch({ type: "removeFilter", field: filter.field });
    }
  };
  return (
    <ReasonDisplayContext value={true}>
      <header className="qg-sidebar-head">
        <SidebarTitle mode={mode} />
        <SidebarAdd
          parked={shownFilters.parked}
          reason={reason}
          onAdd={shownFilters.show}
        />
        <SidebarClear reason={reason} />
        <SidebarClose mode={mode} />
      </header>
      {shownFilters.shown.map((shown) => (
        <SidebarSection
          key={shown.filter.field}
          shown={shown}
          onRemove={remove}
          reason={reason}
        />
      ))}
    </ReasonDisplayContext>
  );
}

export interface FilterSidebarLayoutProps {
  children: ReactNode;
}

export function FilterSidebarLayout({ children }: FilterSidebarLayoutProps) {
  const format = useFormat();
  const mode = use(SidebarModeContext);
  if (mode === "drawer") {
    return (
      <div className="qg-sidebar-layout">
        <DrawerBackdrop className="qg-drawer-backdrop" />
        <DrawerContent
          className="qg-drawer qg-sidebar"
          data-part="filter-sidebar"
        >
          <SidebarBody mode={mode} />
        </DrawerContent>
        <div className="qg-sidebar-content">{children}</div>
      </div>
    );
  }
  return (
    <div className="qg-sidebar-layout">
      <CollapsiblePanel
        className="qg-sidebar"
        render={<aside />}
        aria-label={format("filters")}
        data-part="filter-sidebar"
      >
        <SidebarBody mode={mode} />
      </CollapsiblePanel>
      <div className="qg-sidebar-content">{children}</div>
    </div>
  );
}
