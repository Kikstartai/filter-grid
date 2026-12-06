import { formatMessage, formatProblem } from "../../messages/format-message.ts";
import { formatValue } from "../../model/format.ts";
import type {
  BaseFieldDef,
  BaseGridDef,
  GridRow,
} from "../../model/grid-def.ts";
import type { EditText } from "./edit-text.ts";

export const FIELDS: BaseFieldDef[] = [
  { key: "id", label: "ID", type: "text" },
  { key: "title", label: "Title", type: "text" },
  { key: "owner", label: "Owner", type: "text" },
  { key: "note", label: "Note", type: "text", nullable: true },
  { key: "points", label: "Points", type: "integer" },
];
export const DEF: BaseGridDef = {
  id: "tasks",
  fields: FIELDS,
  defaultSort: [{ field: "title", direction: "asc" }],
  searchFields: ["title"],
};
export const ROWS: GridRow[] = ["a", "b", "c"].map((id) => ({
  id,
  title: `Title ${id}`,
  owner: `Owner ${id}`,
  note: null,
  points: 1,
}));
export const TEXT: EditText = {
  format: (key, params) => formatMessage(undefined, "en", key, params),
  formatProblem: (problem) => formatProblem(undefined, "en", problem),
  formatCell: (field, value) =>
    formatValue(field, value, { locale: "en", timeZone: "UTC" }),
  locale: "en",
  currency: undefined,
  timeZone: "UTC",
};
