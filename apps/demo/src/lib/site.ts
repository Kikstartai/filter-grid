import type { LayoutOption } from "@kikstart/filter-grid-react/ui";

export const KIKSTART_URL = "https://kikstart.ai";
export const REPO_URL = "https://github.com/Kikstartai/query-grid";
export const PACKAGE_NAME = "@kikstart/filter-grid";
export const INSTALL_LINE = `npm install ${PACKAGE_NAME} ${PACKAGE_NAME}-react @ui-sdk/core@beta @ui-sdk/react@beta`;

export const LAYOUTS: LayoutOption[] = [
  { layout: "table", label: "Table" },
  { layout: "list", label: "List" },
  { layout: "board", label: "Board" },
];

interface DemoLink {
  href: string;
  label: string;
  note: string;
}

export const DEMO_LINKS: DemoLink[] = [
  {
    href: "/orders",
    label: "Grid",
    note: "620,000 orders on Postgres: filters, facets, counts, totals and keyset paging",
  },
  {
    href: "/orders?layout=list",
    label: "List",
    note: "the same query as a virtualised card list",
  },
  {
    href: "/orders?layout=board",
    label: "Board",
    note: "one keyset feed per status, with server-checked moves",
  },
  {
    href: "/storefront",
    label: "Storefront",
    note: "a server-rendered product list: SQL reads the first page into the HTML, a next link works without script, and Load more continues through the Neon Data API",
  },
  {
    href: "/memory",
    label: "In memory",
    note: "the same parts over 400 rows held in the browser",
  },
  {
    href: "/editing",
    label: "Editing",
    note: "edit text cells like a spreadsheet: drafts in the browser, Save and Cancel, conflicts checked at Save",
  },
  {
    href: "/features",
    label: "Grid features",
    note: "sort by several columns, CSV export, selection for bulk actions, row open and actions, drag reorder and ready-made cells, each with a note on how to try it",
  },
  {
    href: "/localized/af",
    label: "Localized",
    note: "the same grid in English, Afrikaans and Arabic: translated messages and labels, and numbers, dates and plurals in the page's locale",
  },
  {
    href: "/restyled",
    label: "Restyled",
    note: "the same parts restyled by repointing UI SDK's tokens in one short stylesheet",
  },
  {
    href: "/rtl",
    label: "Right to left",
    note: 'the grid route under dir="rtl": pinning, resize, the sidebar and the chips mirror',
  },
  {
    href: "/components",
    label: "Base components",
    note: "the controlled components with plain props: no provider, no query state, no server",
  },
  {
    href: "/parts/facets",
    label: "One part alone",
    note: "the facet panel mounted by itself over the query state",
  },
];

export const PART_NAMES = [
  "filter-bar",
  "chips",
  "sidebar",
  "facets",
  "count",
  "total",
  "grid",
  "list",
  "board",
] as const;

export type PartName = (typeof PART_NAMES)[number];

export function isPartName(value: string): value is PartName {
  return (PART_NAMES as readonly string[]).includes(value);
}
