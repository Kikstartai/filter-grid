import { isGroupField } from "@kikstart/filter-grid";

import type { SqlGridDef } from "./sql-def.ts";
import type { SqlExecutor } from "./sql-source.ts";
import type { SqlQuery } from "./sql.ts";

const PLAIN_DEF: SqlGridDef = {
  id: "things",
  relation: "things",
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
};

// A test def offers every field as a filter and a sort, and every field that can group as a group, so the handler's own checks are what a test exercises.
export function offerAll(def: SqlGridDef): SqlGridDef {
  const keys = def.fields.map((field) => field.key);
  const groups = def.fields.filter(isGroupField).map((field) => field.key);
  return { ...def, filters: keys, sorts: keys, groups };
}

export const TEST_DEF = offerAll(PLAIN_DEF);

export interface RecordingExecutor {
  execute: SqlExecutor;
  sent: SqlQuery[];
}

export function recordingExecutor(
  answer: object[] | ((sql: SqlQuery) => object[]),
): RecordingExecutor {
  const sent: SqlQuery[] = [];
  const execute: SqlExecutor = async <T extends object>(sql: SqlQuery) => {
    sent.push(sql);
    return (typeof answer === "function" ? answer(sql) : answer) as T[];
  };
  return { execute, sent };
}
