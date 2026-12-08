"use client";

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
import {
  Children,
  createContext,
  use,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";

import { PERSISTED_LAYOUT } from "@kikstart/filter-grid";
import { readGridVariable } from "./layout-paint.ts";

import { useFilterGridMeta } from "../provider/filter-grid-context.tsx";
import {
  useEditLock,
  useQueryState,
  useSidebarState,
} from "../provider/filter-grid-hooks.ts";
import { FieldFilter, type FilterBodyPartProps } from "./field-filter.tsx";
import { ReasonDisplayContext } from "./field-frame.tsx";
import { SlidersIcon, XIcon } from "./icons.tsx";
import { useFormat } from "./messages.tsx";
import { AddFilterMenu, ShownFilterRemove } from "./shown-filter-controls.tsx";
import {
  useShownFilters,
  type ShownFilter,
  type ShownFilters,
} from "./use-shown-filters.ts";

const SIDEBAR_WIDE_QUERY = "(min-width: 48rem)";

type SidebarMode = "panel" | "drawer";

const SidebarModeContext = createContext<SidebarMode>("panel");

let wideMedia: MediaQueryList | null = null;

function getWideMedia(): MediaQueryList {
  wideMedia ??= window.matchMedia(SIDEBAR_WIDE_QUERY);
  return wideMedia;
}

function subscribeWide(listener: () => void): () => void {
  const media = getWideMedia();
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}

// The server and the first render draw the wide layout, so a page read without script shows the sidebar beside the content.
function useSidebarMode(): SidebarMode {
  const wide = useSyncExternalStore(
    subscribeWide,
    () => getWideMedia().matches,
    () => true,
  );
  return wide ? "panel" : "drawer";
}

export interface FilterSidebarProps {
  defaultOpen?: boolean;
  children: ReactNode;
}

// While the page hydrates the panel is drawn open and the layout script's variable shows or hides it, so a sidebar saved either way paints as saved.
function sidebarStyle(
  id: string,
  hydrating: boolean,
  open: boolean,
): CSSProperties {
  const display = PERSISTED_LAYOUT.sidebarDisplay(open);
  return {
    "--qg-sidebar-display": hydrating
      ? readGridVariable(id, "sidebar", display)
      : display,
  } as CSSProperties;
}

export function FilterSidebar({
  defaultOpen = true,
  children,
}: FilterSidebarProps) {
  const mode = useSidebarMode();
  const sidebar = useSidebarState();
  const { def } = useFilterGridMeta();
  const open = sidebar.open ?? defaultOpen;
  return (
    <SidebarModeContext value={mode}>
      <Drawer side="start">
        <Collapsible
          className="qg-sidebar-root"
          style={sidebarStyle(def.id, sidebar.hydrating, open)}
          open={sidebar.hydrating || open}
          onOpenChange={(open: boolean) => sidebar.setOpen(open)}
        >
          {children}
        </Collapsible>
      </Drawer>
    </SidebarModeContext>
  );
}

function ActiveCount() {
  const query = useQueryState();
  const count = query.filters.length;
  if (count === 0) {
    return null;
  }
  return (
    <bdi className="qg-count-pill" data-sidebar-active={count}>
      {count}
    </bdi>
  );
}

function ToggleContent() {
  const format = useFormat();
  return (
    <>
      <SlidersIcon />
      <bdi>{format("filters")}</bdi>
      <ActiveCount />
    </>
  );
}

// Both triggers are in the server HTML and the stylesheet shows the one for the width, so hydration never replaces the button.
export function FilterSidebarToggle() {
  const format = useFormat();
  const query = useQueryState();
  const label = format("filters-active", { count: query.filters.length });
  const shared = {
    className: "qg-toolbar-button qg-sidebar-toggle",
    "aria-description": label,
    "data-part": "filter-sidebar-trigger",
    "data-active": query.filters.length > 0 ? "" : undefined,
  };
  return (
    <>
      <CollapsibleTrigger {...shared} data-sidebar-toggle="panel">
        <ToggleContent />
      </CollapsibleTrigger>
      <DrawerTrigger {...shared} data-sidebar-toggle="drawer">
        <ToggleContent />
      </DrawerTrigger>
    </>
  );
}

interface SidebarSectionProps {
  shown: ShownFilter;
  onRemove: (shown: ShownFilter) => void;
  reason: string | null;
}

function SectionBody({ children }: FilterBodyPartProps) {
  return (
    <CollapsiblePanel className="qg-sidebar-section-panel">
      {children}
    </CollapsiblePanel>
  );
}

function SectionClear(props: SidebarSectionProps) {
  return (
    <ShownFilterRemove
      {...props}
      marker={{ "data-section-clear": props.shown.filter.field }}
    />
  );
}

function toSectionMarkers({ filter, active }: ShownFilter) {
  return {
    className: "qg-sidebar-section",
    "data-section": filter.field,
    "data-active": active ? "" : undefined,
  };
}

function SidebarSection(props: SidebarSectionProps) {
  const { filter, field } = props.shown;
  if (filter.control === "switch") {
    return (
      <div {...toSectionMarkers(props.shown)}>
        <FieldFilter
          field={field}
          def={filter}
          actions={<SectionClear {...props} />}
        />
      </div>
    );
  }
  return (
    <Collapsible defaultOpen {...toSectionMarkers(props.shown)}>
      <FieldFilter
        field={field}
        def={filter}
        head={
          <CollapsibleTrigger
            className="qg-sidebar-section-trigger"
            data-section-toggle={filter.field}
          >
            <bdi>{filter.label}</bdi>
          </CollapsibleTrigger>
        }
        actions={<SectionClear {...props} />}
        Body={SectionBody}
      />
    </Collapsible>
  );
}

function SidebarTitle() {
  const format = useFormat();
  const mode = use(SidebarModeContext);
  if (mode === "drawer") {
    return (
      <DrawerTitle className="qg-sidebar-title">
        <bdi>{format("filters")}</bdi>
      </DrawerTitle>
    );
  }
  return (
    <h2 className="qg-sidebar-title">
      <bdi>{format("filters")}</bdi>
    </h2>
  );
}

function SidebarClose() {
  const format = useFormat();
  const mode = use(SidebarModeContext);
  if (mode !== "drawer") {
    return null;
  }
  return (
    <DrawerClose aria-label={format("close-filters")} data-sidebar-close>
      <XIcon />
    </DrawerClose>
  );
}

const ShownFiltersContext = createContext<ShownFilters | null>(null);

export function FilterSidebarHeader() {
  const reason = useEditLock();
  const shownFilters = use(ShownFiltersContext);
  if (!shownFilters) {
    return null;
  }
  return (
    <header className="qg-sidebar-head">
      <SidebarTitle />
      <AddFilterMenu
        hidden={shownFilters.hidden}
        reason={reason}
        onAdd={shownFilters.show}
        part="sidebar-add"
        menuPart="sidebar-add-menu"
      />
      <SidebarClose />
    </header>
  );
}

export function FilterSidebarSections() {
  const reason = useEditLock();
  const shownFilters = use(ShownFiltersContext);
  if (!shownFilters) {
    return null;
  }
  return shownFilters.shown.map((shown) => (
    <SidebarSection
      key={shown.filter.field}
      shown={shown}
      onRemove={shownFilters.remove}
      reason={reason}
    />
  ));
}

interface SidebarBodyProps {
  panel: ReactNode;
}

function SidebarPanelContent({ panel }: SidebarBodyProps) {
  if (Children.toArray(panel).length === 0) {
    return (
      <>
        <FilterSidebarHeader />
        <FilterSidebarSections />
      </>
    );
  }
  return panel;
}

function SidebarBody({ panel }: SidebarBodyProps) {
  const shownFilters = useShownFilters();
  return (
    <ShownFiltersContext value={shownFilters}>
      <ReasonDisplayContext value={true}>
        <SidebarPanelContent panel={panel} />
      </ReasonDisplayContext>
    </ShownFiltersContext>
  );
}

export interface FilterSidebarLayoutProps {
  panel?: ReactNode;
  children: ReactNode;
}

function SidebarPanel({ panel }: SidebarBodyProps) {
  const format = useFormat();
  const mode = use(SidebarModeContext);
  if (mode === "drawer") {
    return (
      <>
        <DrawerBackdrop className="qg-drawer-backdrop" />
        <DrawerContent
          className="qg-drawer qg-sidebar"
          data-part="filter-sidebar"
        >
          <SidebarBody panel={panel} />
        </DrawerContent>
      </>
    );
  }
  return (
    <CollapsiblePanel
      className="qg-sidebar"
      render={<aside />}
      aria-label={format("filters")}
      data-part="filter-sidebar"
    >
      <SidebarBody panel={panel} />
    </CollapsiblePanel>
  );
}

export function FilterSidebarLayout({
  panel,
  children,
}: FilterSidebarLayoutProps) {
  return (
    <div className="qg-sidebar-layout">
      <SidebarPanel panel={panel} />
      <div className="qg-sidebar-content">{children}</div>
    </div>
  );
}
