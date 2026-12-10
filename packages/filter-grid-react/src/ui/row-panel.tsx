"use client";

import { Button } from "@ui-sdk/react/button";
import {
  createResizableController,
  Resizable,
  ResizableHandle,
  ResizablePanel,
  type ResizableController,
  type ResizableLayoutCommitDetails,
} from "@ui-sdk/react/resizable";
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import {
  createContext,
  use,
  useEffect,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type CSSProperties,
  type ReactNode,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";

import {
  formatValue,
  getField,
  listPanelSections,
  readRowKey,
  resolveRowPanelWidth,
  ROW_PANEL_MAX_SHARE,
  ROW_PANEL_MIN_WIDTH,
  ROW_PANEL_WIDE_WIDTH,
  type BaseFieldDef,
  type BaseGridDef,
  type GridRow,
  type OpenRowState,
  getFieldValue,
} from "@kikstart/filter-grid";

import { readGridVariable } from "./layout-paint.ts";
import {
  useFilterGridMeta,
  useFilterGridState,
} from "../provider/filter-grid-context.tsx";
import {
  useEditMode,
  useRowPanel,
  useRowsState,
  type RowPanelModel,
} from "../provider/filter-grid-hooks.ts";
import { FieldCell } from "./cells.tsx";
import type { GridCells } from "./fields.ts";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  CollapseIcon,
  ExpandIcon,
  XIcon,
} from "./icons.tsx";
import { useFormat, useFormatProblem, useValueFormat } from "./messages.tsx";
import { FILL_COLUMN_STYLE } from "./part-props.ts";
import { LoadingDots } from "./loading-dots.tsx";
import { RowPanelEditContext } from "./row-panel-edit.ts";

const PANEL_ID = "fg-row-panel";
// Resizable's own look pads its panels and frames the group, which would take the panel's width from what the def and the user set.
const FLUSH_GROUP = { borderWidth: 0, borderRadius: 0, minBlockSize: 0 };
const FLUSH_PANEL = { padding: 0 };

export interface RowPanelBodyProps {
  row: GridRow;
}

interface RowPanelOptions {
  titleField?: string;
  cells?: GridCells;
  body?: ComponentType<RowPanelBodyProps>;
  footer?: (row: GridRow) => ReactNode;
}

const RowPanelContext = createContext<RowPanelOptions>({});

export interface RowPanelProps extends RowPanelOptions {
  children: ReactNode;
}

export function RowPanel({ children, ...options }: RowPanelProps) {
  const { rowPanel } = useFilterGridState();
  useEffect(() => rowPanel.attach(), [rowPanel]);
  return <RowPanelContext value={options}>{children}</RowPanelContext>;
}

function subscribeSize(el: HTMLElement | null) {
  return (listener: () => void) => {
    if (!el) {
      return () => undefined;
    }
    const observer = new ResizeObserver(listener);
    observer.observe(el);
    return () => observer.disconnect();
  };
}

// The server and the first render draw the panel beside the grid.
function useInlineSize(el: HTMLElement | null): number | null {
  return useSyncExternalStore(
    subscribeSize(el),
    () => el?.clientWidth ?? null,
    () => null,
  );
}

function resolveTitleField(
  def: BaseGridDef,
  key: string | undefined,
): BaseFieldDef | null {
  const named = key ? getField(def, key) : null;
  return named ?? listPanelSections(def)[0]?.fields[0] ?? null;
}

function usePanelTitle(row: GridRow | null): string {
  const { def } = useFilterGridMeta();
  const view = useValueFormat();
  const format = useFormat();
  const { titleField } = use(RowPanelContext);
  const field = resolveTitleField(def, titleField);
  const fallback = format("row-panel");
  if (!row || !field) {
    return fallback;
  }
  return formatValue(field, getFieldValue(field, row), view) || fallback;
}

interface StepTargets {
  previous: string | null;
  next: string | null;
}

function useStepTargets(open: OpenRowState): StepTargets {
  const { def } = useFilterGridMeta();
  const { rows } = useRowsState();
  const at =
    open.status === "shown" && open.matches && open.row
      ? rows.indexOf(open.row)
      : -1;
  if (at < 0) {
    return { previous: null, next: null };
  }
  const before = rows[at - 1];
  const after = rows[at + 1];
  return {
    previous: before ? readRowKey(def, before) : null,
    next: after ? readRowKey(def, after) : null,
  };
}

interface PanelHeaderProps {
  panel: RowPanelModel;
  title: string;
  cover: boolean;
}

interface EditActionsProps {
  open: OpenRowState;
}

function EditActions({ open }: EditActionsProps) {
  const editing = use(RowPanelEditContext);
  if (!editing) {
    return null;
  }
  const { Actions } = editing;
  return <Actions open={open} />;
}

function PanelHeader({ panel, title, cover }: PanelHeaderProps) {
  const format = useFormat();
  const steps = useStepTargets(panel.open);
  const { expanded } = panel.size;
  return (
    <div className="fg-row-panel-header" data-part="row-panel-header">
      <h2 className="fg-row-panel-title">
        <bdi>{title}</bdi>
      </h2>
      <div className="fg-row-panel-actions">
        <EditActions open={panel.open} />
        <div className="fg-row-panel-steps">
          <Button
            className="fg-row-panel-icon"
            aria-label={format("row-panel-previous")}
            disabled={steps.previous === null}
            data-row-panel="previous"
            onClick={() => steps.previous && panel.followRow(steps.previous)}
          >
            <ChevronUpIcon />
          </Button>
          <Button
            className="fg-row-panel-icon"
            aria-label={format("row-panel-next")}
            disabled={steps.next === null}
            data-row-panel="next"
            onClick={() => steps.next && panel.followRow(steps.next)}
          >
            <ChevronDownIcon />
          </Button>
        </div>
        <div className="fg-row-panel-window">
          <Button
            className="fg-row-panel-icon"
            hidden={cover}
            aria-label={format(
              expanded ? "row-panel-collapse" : "row-panel-expand",
            )}
            data-row-panel={expanded ? "collapse" : "expand"}
            onClick={() => panel.setExpanded(!expanded)}
          >
            {expanded ? <CollapseIcon /> : <ExpandIcon />}
          </Button>
          <Button
            className="fg-row-panel-icon"
            aria-label={format("row-panel-close")}
            data-row-panel="close"
            onClick={panel.close}
          >
            <XIcon />
          </Button>
        </div>
      </div>
    </div>
  );
}

interface PanelSectionsProps {
  row: GridRow;
}

function PanelSections({ row }: PanelSectionsProps) {
  const { def } = useFilterGridMeta();
  const { cells = {} } = use(RowPanelContext);
  return listPanelSections(def).map((section, index) => (
    <section
      key={section.label ?? index}
      className="fg-row-panel-section"
      data-part="row-panel-section"
    >
      {section.label ? (
        <h3 className="fg-row-panel-section-title">
          <bdi>{section.label}</bdi>
        </h3>
      ) : null}
      <dl className="fg-row-panel-fields">
        {section.fields.map((field) => (
          <PanelField
            key={field.key}
            row={row}
            field={field}
            cell={cells[field.key]}
          />
        ))}
      </dl>
    </section>
  ));
}

interface PanelFieldProps {
  row: GridRow;
  field: BaseFieldDef;
  cell: GridCells[string] | undefined;
}

function PanelField({ row, field, cell }: PanelFieldProps) {
  const FieldRow = use(RowPanelEditContext)?.FieldRow ?? null;
  if (FieldRow) {
    return (
      <FieldRow row={row} field={field}>
        <FieldCell
          field={field}
          value={getFieldValue(field, row)}
          row={row}
          cell={cell}
        />
      </FieldRow>
    );
  }
  return (
    <div className="fg-row-panel-field" data-panel-field={field.key}>
      <dt>
        <bdi>{field.label}</bdi>
      </dt>
      <dd>
        <FieldCell
          field={field}
          value={getFieldValue(field, row)}
          row={row}
          cell={cell}
        />
      </dd>
    </div>
  );
}

export interface RowPanelFieldProps {
  field: string;
}

export function RowPanelField({ field: key }: RowPanelFieldProps) {
  const { def } = useFilterGridMeta();
  const { cells = {} } = use(RowPanelContext);
  const { row } = useRowPanel().open;
  const field = getField(def, key);
  if (!row || !field) {
    return null;
  }
  return (
    <dl className="fg-row-panel-fields">
      <PanelField row={row} field={field} cell={cells[field.key]} />
    </dl>
  );
}

interface PanelContentProps {
  row: GridRow;
}

function PanelContent({ row }: PanelContentProps) {
  const { body: Body } = use(RowPanelContext);
  if (Body) {
    return <Body row={row} />;
  }
  return <PanelSections row={row} />;
}

interface PanelBodyProps {
  open: OpenRowState;
}

function EditNotes({ open }: PanelBodyProps) {
  const Notes = use(RowPanelEditContext)?.Notes ?? null;
  if (!Notes) {
    return null;
  }
  return <Notes open={open} />;
}

function PanelBody({ open }: PanelBodyProps) {
  const format = useFormat();
  const formatProblem = useFormatProblem();
  if (open.status === "loading") {
    return (
      <div className="fg-notice-loading" data-row-panel-state="loading">
        <LoadingDots label={format("row-panel-loading")} />
      </div>
    );
  }
  if (open.problem) {
    return (
      <p
        className="fg-row-panel-note"
        data-row-panel-state="failed"
        role="alert"
      >
        <bdi>{formatProblem(open.problem)}</bdi>
      </p>
    );
  }
  if (!open.row) {
    return (
      <p className="fg-row-panel-note" data-row-panel-state="missing">
        <bdi>{format("row-panel-missing")}</bdi>
      </p>
    );
  }
  return (
    <>
      <EditNotes open={open} />
      <NotMatching open={open} />
      <PanelContent row={open.row} />
    </>
  );
}

function NotMatching({ open }: PanelBodyProps) {
  const format = useFormat();
  if (open.matches) {
    return null;
  }
  return (
    <p className="fg-row-panel-note" data-row-panel-state="not-matching">
      <bdi>{format("row-panel-not-matching")}</bdi>
    </p>
  );
}

interface PanelFooterProps {
  row: GridRow | null;
}

function PanelFooter({ row }: PanelFooterProps) {
  const { footer } = use(RowPanelContext);
  if (!footer || !row) {
    return null;
  }
  return (
    <div className="fg-row-panel-footer" data-part="row-panel-footer">
      {footer(row)}
    </div>
  );
}

interface PanelAsideProps {
  panel: RowPanelModel;
  cover: boolean;
}

function focusOpenRow(layout: HTMLElement | null) {
  const target =
    layout?.querySelector<HTMLElement>("[data-open-row] [data-col]") ??
    layout?.querySelector<HTMLElement>("[data-open-row]");
  target?.focus({ preventScroll: true });
}

function PanelAside({ panel, cover }: PanelAsideProps) {
  const title = usePanelTitle(panel.open.row);
  const onEditKey = use(RowPanelEditContext)?.onKeyDown ?? null;
  const closeFromPanel = (event: ReactKeyboardEvent<HTMLElement>) => {
    onEditKey?.(event);
    const inPopup = (event.target as Element).closest(
      "[role=dialog], [role=menu], [role=listbox], input, textarea",
    );
    if (event.key !== "Escape" || event.defaultPrevented || inPopup) {
      return;
    }
    event.preventDefault();
    const layout = event.currentTarget.closest<HTMLElement>(
      ".fg-row-panel-layout",
    );
    panel.close();
    focusOpenRow(layout);
  };
  return (
    <aside
      className="fg-row-panel"
      aria-label={title}
      tabIndex={-1}
      data-part="row-panel"
      data-cover={cover ? "" : undefined}
      data-row-panel-status={panel.open.status}
      onKeyDown={closeFromPanel}
    >
      <PanelHeader panel={panel} title={title} cover={cover} />
      <ScrollArea className="fg-row-panel-body">
        <ScrollAreaViewport className="fg-row-panel-viewport">
          <ScrollAreaContent>
            <PanelBody open={panel.open} />
          </ScrollAreaContent>
        </ScrollAreaViewport>
        <ScrollAreaScrollbar>
          <ScrollAreaThumb />
        </ScrollAreaScrollbar>
      </ScrollArea>
      <PanelFooter row={panel.open.row} />
    </aside>
  );
}

interface SidePanelProps {
  panel: RowPanelModel;
  controller: ResizableController;
}

function SidePanel({ panel, controller }: SidePanelProps) {
  const format = useFormat();
  const width = resolveRowPanelWidth(panel.size);
  useEffect(() => {
    controller.resize(PANEL_ID, `${width}px`);
  }, [controller, width]);
  if (panel.open.status === "closed") {
    return null;
  }
  return (
    <>
      <ResizableHandle
        className="fg-row-panel-handle"
        aria-label={format("row-panel-resize")}
        data-part="row-panel-handle"
      />
      <ResizablePanel
        id={PANEL_ID}
        className="fg-row-panel-slot"
        style={FLUSH_PANEL}
        defaultSize={`${width}px`}
        minSize={`${ROW_PANEL_MIN_WIDTH}px`}
        maxSize={`${ROW_PANEL_MAX_SHARE * 100}%`}
      >
        <PanelAside panel={panel} cover={false} />
      </ResizablePanel>
    </>
  );
}

interface CoverPanelProps {
  panel: RowPanelModel;
}

function CoverPanel({ panel }: CoverPanelProps) {
  if (panel.open.status === "closed") {
    return null;
  }
  return <PanelAside panel={panel} cover />;
}

interface PanelStatusProps {
  open: OpenRowState;
  hidden: boolean;
}

function PanelStatus({ open, hidden }: PanelStatusProps) {
  const format = useFormat();
  const closed = hidden || open.status === "closed";
  return (
    <bdi className="fg-row-panel-status" role="status">
      {format(closed ? "row-panel-closed" : "row-panel-open")}
    </bdi>
  );
}

function isRegionKey(event: ReactKeyboardEvent): boolean {
  return event.key === "F6" && !event.altKey && !event.ctrlKey;
}

function moveRegion(event: ReactKeyboardEvent<HTMLElement>) {
  if (!isRegionKey(event) || event.defaultPrevented) {
    return;
  }
  const layout = event.currentTarget;
  const aside = layout.querySelector<HTMLElement>(".fg-row-panel");
  if (!aside) {
    return;
  }
  event.preventDefault();
  if (aside.contains(event.target as Node)) {
    focusOpenRow(layout);
    return;
  }
  aside.focus();
}

export interface RowPanelLayoutProps {
  children: ReactNode;
}

// While the page hydrates, the layout script's saved width reaches the side panel through the stylesheet, clamped as the resizable group clamps it.
function layoutStyle(id: string, hydrating: boolean): CSSProperties {
  if (!hydrating) {
    return FILL_COLUMN_STYLE;
  }
  const saved = readGridVariable(id, "row-panel");
  return {
    ...FILL_COLUMN_STYLE,
    "--fg-row-panel-width": `clamp(${ROW_PANEL_MIN_WIDTH}px, ${saved}, ${ROW_PANEL_MAX_SHARE * 100}%)`,
  } as CSSProperties;
}

export function RowPanelLayout({ children }: RowPanelLayoutProps) {
  const panel = useRowPanel();
  const { def } = useFilterGridMeta();
  const [layout, setLayout] = useState<HTMLElement | null>(null);
  const [controller] = useState(() => createResizableController());
  const inline = useInlineSize(layout);
  const cover = inline !== null && inline < ROW_PANEL_WIDE_WIDTH;
  const hidden = useEditMode();
  const commit = (sizes: number[]) => {
    const share = sizes[1];
    if (share !== undefined && layout) {
      panel.setWidth((share / 100) * layout.clientWidth);
    }
  };
  return (
    <div
      ref={setLayout}
      className="fg-row-panel-layout"
      data-part="row-panel-layout"
      data-cover={cover ? "" : undefined}
      style={layoutStyle(def.id, panel.hydrating)}
      onKeyDown={moveRegion}
    >
      <Resizable
        className="fg-row-panel-group"
        style={FLUSH_GROUP}
        controller={controller}
        onLayoutCommit={(
          sizes: number[],
          details: ResizableLayoutCommitDetails,
        ) => {
          if (details.reason === "drag" || details.reason === "step-key") {
            commit(sizes);
          }
        }}
      >
        <ResizablePanel className="fg-row-panel-content" style={FLUSH_PANEL}>
          {children}
        </ResizablePanel>
        {cover || hidden ? null : (
          <SidePanel panel={panel} controller={controller} />
        )}
      </Resizable>
      {cover && !hidden ? <CoverPanel panel={panel} /> : null}
      <PanelStatus open={panel.open} hidden={hidden} />
    </div>
  );
}
