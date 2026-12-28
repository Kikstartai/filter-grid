import type { BaseGridDef, FieldOption, GridRow } from "@kikstart/filter-grid";

export const ROW_COUNT = 40;

export const PAGE_SIZE = 200;
export const PAGED_ROW_COUNT = 300;

export const STATUSES: FieldOption[] = [
  { value: "todo", label: "To do" },
  { value: "doing", label: "Doing" },
  { value: "done", label: "Done" },
];

export const TEAMS: FieldOption[] = [
  { value: "north", label: "North" },
  { value: "south", label: "South" },
];

export const TRANSITIONS: [string, string][] = [
  ["todo", "doing"],
  ["doing", "todo"],
  ["doing", "done"],
  ["done", "doing"],
];

export const EDITABLE_FIELDS = ["title", "owner"];

const OWNERS = ["Ayanda", "Lerato", "Pieter", "Priya", "Kwame"];

const SUBJECTS = [
  "Apple",
  "Banana",
  "Cherry",
  "Damson",
  "Elder",
  "Fig",
  "Grape",
  "Hazel",
];

export const HARNESS_GRID_DEF: BaseGridDef = {
  id: "harness",
  defaultSort: [{ field: "number", direction: "asc" }],
  laneField: "status",
  viewTypes: ["table", "list", "cards", "board"],
  reorderField: "rank",
  searchFields: ["title"],
  filters: ["title", "status", "team", "owner", "points", "due_on"],
  sorts: ["number", "title", "status", "team", "owner", "points", "due_on"],
  groups: ["status", "team"],
  fields: [
    { key: "id", label: "ID", type: "id", hidden: true },
    {
      key: "number",
      label: "Task",
      type: "integer",
      digitGrouping: false,
      width: 90,
      pinned: true,
    },
    { key: "title", label: "Title", type: "text", width: 200 },
    {
      key: "status",
      label: "Status",
      type: "enum",
      options: STATUSES,
      width: 120,
    },
    { key: "team", label: "Team", type: "enum", options: TEAMS, width: 110 },
    { key: "owner", label: "Owner", type: "text", width: 120 },
    { key: "points", label: "Points", type: "integer", width: 90 },
    { key: "due_on", label: "Due", type: "date", width: 130 },
  ],
};

export function listHarnessRows(count = ROW_COUNT): GridRow[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `00000000-0000-7000-8000-${String(index + 1).padStart(12, "0")}`,
    number: index + 1,
    title: `${SUBJECTS[index % SUBJECTS.length]} ${index + 1}`,
    status: STATUSES[index % STATUSES.length].value,
    team: TEAMS[Math.floor(index / 4) % TEAMS.length].value,
    owner: OWNERS[index % OWNERS.length],
    points: ((index * 7) % 13) + 1,
    due_on: new Date(Date.UTC(2026, 0, 1 + index)).toISOString().slice(0, 10),
    rank: count - index,
  }));
}
