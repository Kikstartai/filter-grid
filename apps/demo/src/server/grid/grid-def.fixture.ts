import type { ServerGridDef } from "./server-def";

export const TEST_DEF: ServerGridDef = {
  id: "things",
  table: "things",
  defaultSort: [{ field: "created_at", direction: "desc" }],
  laneField: "status",
  totalFields: ["total", "number"],
  fields: [
    { key: "id", label: "ID", type: "id" },
    { key: "number", label: "Number", type: "integer" },
    {
      key: "created_at",
      label: "Created",
      type: "datetime",
    },
    { key: "total", label: "Total", type: "money" },
    {
      key: "status",
      label: "Status",
      type: "enum",
      options: [
        { value: "open", label: "Open" },
        { value: "done", label: "Done" },
      ],
    },
    {
      key: "region",
      label: "Region",
      type: "enum",
      options: [
        { value: "north", label: "North" },
        { value: "south", label: "South" },
      ],
    },
    { key: "name", label: "Name", type: "text" },
    {
      key: "note",
      label: "Note",
      type: "text",
      nullable: true,
    },
  ],
  searchFields: ["name", "number"],
  indexes: [
    { filter: [], sort: ["created_at"] },
    { filter: [], sort: ["total"] },
    { filter: ["status"], sort: ["created_at"] },
    { filter: ["status"], sort: ["total"] },
    { filter: ["region"], sort: ["created_at"] },
  ],
};

export const OPEN_DEF: ServerGridDef = {
  ...TEST_DEF,
  indexes: [
    ...(TEST_DEF.indexes ?? []),
    { filter: ["note"], sort: ["number"] },
    { text: "name" },
  ],
};
