import type { BaseFieldDef, BaseGridDef } from "./grid-def.ts";

export const EDIT_FIELDS: BaseFieldDef[] = [
  { key: "id", label: "ID", type: "id" },
  { key: "title", label: "Title", type: "text" },
  { key: "note", label: "Note", type: "text", nullable: true },
  { key: "points", label: "Points", type: "integer", nullable: true },
  { key: "ratio", label: "Ratio", type: "decimal", nullable: true },
  { key: "budget", label: "Budget", type: "money", currency: "ZAR" },
  { key: "done", label: "Done", type: "boolean" },
  {
    key: "status",
    label: "Status",
    type: "enum",
    options: [
      { value: "open", label: "Open" },
      { value: "in_review", label: "In review" },
      { value: "done", label: "Done" },
    ],
  },
  {
    key: "tags",
    label: "Tags",
    type: "array",
    maxValues: 3,
    options: [
      { value: "bug", label: "Bug" },
      { value: "ui", label: "Interface" },
      { value: "api", label: "API" },
      { value: "docs", label: "Docs" },
    ],
  },
  { key: "due", label: "Due", type: "date", nullable: true },
  { key: "seen_at", label: "Seen", type: "datetime", nullable: true },
];

export const EDIT_DEF: BaseGridDef = {
  id: "edits",
  fields: EDIT_FIELDS,
  defaultSort: [{ field: "title", direction: "asc" }],
  laneField: "status",
  viewTypes: ["table", "list", "cards", "board"],
  groups: ["status"],
  searchFields: ["title"],
  reorderField: "position",
};

export function editField(key: string): BaseFieldDef {
  const field = EDIT_FIELDS.find((item) => item.key === key);
  if (!field) {
    throw new Error(`no field ${key}`);
  }
  return field;
}
