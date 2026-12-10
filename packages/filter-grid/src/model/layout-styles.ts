import {
  COLUMN_DEFAULT_WIDTH,
  layoutColumns,
  listEstimatedFloors,
  type ColumnState,
  type LayoutField,
} from "./column-state.ts";
import type { GridLayout } from "./grid-state.ts";
import type { GridDisplay } from "./query-store.ts";
import { resolveRowPanelWidth } from "./row-panel-state.ts";

export type LayoutVariables = Record<string, string>;

export type GridVariable = "cols" | "pinned" | "sidebar" | "row-panel";

export type ViewVariable = "frame" | "pending" | "switch" | "sort";

export type ColumnVariable =
  | "w"
  | "o"
  | "s"
  | "pin"
  | "p"
  | "d"
  | "b"
  | "h"
  | "g";

export interface LayoutDef {
  id: string;
  fields: LayoutField[];
}

export function toVariableName(text: string): string {
  return text.replace(
    /[^a-zA-Z0-9-]/g,
    (char) => `_${char.charCodeAt(0).toString(16)}_`,
  );
}

export function toLayoutPrefix(id: string): string {
  return `--fg-${toVariableName(id)}`;
}

export function fingerprintFields(fields: Pick<LayoutField, "key">[]): string {
  let hash = 0x811c9dc5;
  for (const char of JSON.stringify(fields.map((field) => field.key))) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

// The column variables carry the def's fingerprint, so styles stored for other fields are never read by the grid.
export function toColumnPrefix(def: LayoutDef): string {
  return `${toLayoutPrefix(def.id)}-${fingerprintFields(def.fields)}`;
}

export function columnVariable(
  prefix: string,
  key: string,
  name: ColumnVariable,
): string {
  return `${prefix}-${toVariableName(key)}-${name}`;
}

export function gridVariable(prefix: string, name: GridVariable): string {
  return `${prefix}--${name}`;
}

export function viewVariable(
  urlPrefix: string,
  display: GridDisplay,
  name: ViewVariable,
): string {
  return `--fg-url_${toVariableName(urlPrefix)}_${display}-${name}`;
}

export function sidebarDisplay(open: boolean): string {
  return open ? "block" : "none";
}

export function listColumnVariables(
  prefix: string,
  fields: LayoutField[],
  columns: ColumnState[],
): LayoutVariables {
  const placed = layoutColumns(fields, columns, listEstimatedFloors(fields));
  const variables: LayoutVariables = {};
  let total = 0;
  let pinnedWidth = 0;
  for (const field of fields) {
    const index = placed.findIndex((column) => column.field.key === field.key);
    const column = placed[index];
    const state = columns.find((item) => item.key === field.key);
    const pinned = column?.pinned === true;
    const set = (name: ColumnVariable, value: string) => {
      variables[columnVariable(prefix, field.key, name)] = value;
    };
    set("w", `${column?.width ?? state?.width ?? COLUMN_DEFAULT_WIDTH}px`);
    set("o", String(column ? index + 1 : placed.length + 1));
    set("s", `${column?.start ?? 0}px`);
    set("pin", pinned ? "1" : "0");
    set("p", pinned ? "sticky" : "relative");
    set("d", column ? "flex" : "none");
    set("b", column ? "block" : "none");
    set("h", column ? "none" : "flex");
    set("g", index === 0 ? "inline-flex" : "none");
    total += column?.width ?? 0;
    pinnedWidth += pinned ? column.width : 0;
  }
  variables[gridVariable(prefix, "cols")] = `${total}px`;
  variables[gridVariable(prefix, "pinned")] = `${pinnedWidth}px`;
  return variables;
}

export function listLayoutStyles(
  def: LayoutDef,
  layout: Partial<GridLayout>,
): LayoutVariables {
  const prefix = toLayoutPrefix(def.id);
  const variables: LayoutVariables = layout.columns
    ? listColumnVariables(toColumnPrefix(def), def.fields, layout.columns)
    : {};
  if (typeof layout.sidebar === "boolean") {
    variables[gridVariable(prefix, "sidebar")] = sidebarDisplay(layout.sidebar);
  }
  if (layout.rowPanel) {
    variables[gridVariable(prefix, "row-panel")] =
      `${resolveRowPanelWidth(layout.rowPanel)}px`;
  }
  return variables;
}

const VIEW_VARIABLES: ViewVariable[] = ["frame", "pending", "switch", "sort"];

const DISPLAYS: GridDisplay[] = ["table", "list", "board"];

export function clearPendingViews(urlPrefix: string): void {
  const { style } = document.documentElement;
  for (const display of DISPLAYS) {
    for (const name of VIEW_VARIABLES) {
      style.removeProperty(viewVariable(urlPrefix, display, name));
    }
  }
}

// Fixed text with no grid in it: it paints every stored layout's styles and, for a view the address names, hides each other view's frame, switch and Sort and shows its placeholder.
export const FILTER_GRID_SCRIPT = `(function(){var s=document.documentElement.style;function n(t){return t.replace(/[^a-zA-Z0-9-]/g,function(c){return "_"+c.charCodeAt(0).toString(16)+"_"})}var k,v,p,i;try{for(i=0;i<localStorage.length;i++){k=localStorage.key(i);if(!k||k.indexOf("filter-grid:")!==0||k.slice(-7)!==":styles"){continue}try{v=JSON.parse(localStorage.getItem(k)||"null")}catch(e){continue}if(!v||typeof v!=="object"){continue}for(p in v){if(p.indexOf("--fg-")===0&&typeof v[p]==="string"){s.setProperty(p,v[p])}}}}catch(e){}var d=["table","list","board"];new URLSearchParams(location.search).forEach(function(value,name){var x=name==="layout"?"":name.slice(-7)===".layout"?name.slice(0,-7):null;if(x===null||d.indexOf(value)<0){return}d.forEach(function(w){if(w===value){return}var q="--fg-url_"+n(x)+"_"+w+"-";s.setProperty(q+"frame","none");s.setProperty(q+"pending","flex");s.setProperty(q+"switch","hidden");if(value==="board"){s.setProperty(q+"sort","none")}})})})()`;
