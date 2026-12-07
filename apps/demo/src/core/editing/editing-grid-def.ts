import type { BaseGridDef, FieldOption, GridRow } from "@kikstart/filter-grid";

export const EDITING_ROW_COUNT = 120;
export const EDITING_FACET_FIELDS = ["status"];
// Everything but the task number and the owner is declared editable; a type with no editor yet stays read-only in the grid, with its reason.
export const EDITING_EDITABLE_FIELDS = [
  "title",
  "note",
  "status",
  "points",
  "ratio",
  "budget",
  "done",
  "tags",
  "due_on",
  "seen_at",
];

export const EDITING_STATUSES: FieldOption[] = [
  { value: "draft", label: "Draft" },
  { value: "active", label: "Active" },
  { value: "paused", label: "Paused" },
  { value: "closed", label: "Closed" },
];

const TAGS: FieldOption[] = [
  { value: "bug", label: "Bug" },
  { value: "feature", label: "Feature" },
  { value: "chore", label: "Chore" },
  { value: "customer", label: "Customer" },
];

const OWNERS = [
  "Ayanda Zulu",
  "Lerato Mokoena",
  "Pieter Botha",
  "Priya Naidoo",
  "Kwame Mensah",
];
const VERBS = ["Fix", "Design", "Review", "Migrate", "Document", "Test"];
const SUBJECTS = [
  "invoice export",
  "login flow",
  "search index",
  "onboarding email",
  "rate limiter",
  "audit log",
  "pricing page",
];

export const EDITING_GRID_DEF: BaseGridDef = {
  id: "editing",
  defaultSort: [{ field: "number", direction: "asc" }],
  totalFields: ["budget"],
  searchFields: ["title", "owner"],
  filters: [
    "title",
    "status",
    "owner",
    "tags",
    "done",
    "budget",
    "points",
    "due_on",
  ],
  sorts: [
    "number",
    "title",
    "note",
    "owner",
    "status",
    "points",
    "ratio",
    "budget",
    "done",
    "due_on",
    "seen_at",
  ],
  groups: ["status", "done"],
  fields: [
    { key: "id", label: "ID", type: "id", hidden: true },
    {
      key: "number",
      label: "Task",
      type: "integer",
      digitGrouping: false,
      width: 80,
      pinned: true,
    },
    {
      key: "title",
      label: "Title",
      type: "text",
      width: 220,
    },
    {
      key: "note",
      label: "Note",
      type: "text",
      nullable: true,
      width: 200,
    },
    {
      key: "owner",
      label: "Owner",
      type: "text",
      width: 150,
    },
    {
      key: "status",
      label: "Status",
      type: "enum",
      options: EDITING_STATUSES,
      width: 120,
      render: "badge",
      tones: { draft: "neutral", active: "info", paused: "warning" },
    },
    {
      key: "points",
      label: "Points",
      type: "integer",
      width: 90,
    },
    {
      key: "ratio",
      label: "Ratio",
      type: "decimal",
      nullable: true,
      width: 90,
    },
    {
      key: "budget",
      label: "Budget",
      type: "money",
      width: 120,
    },
    {
      key: "done",
      label: "Done",
      type: "boolean",
      width: 80,
    },
    {
      key: "tags",
      label: "Tags",
      type: "array",
      options: TAGS,
      maxValues: 3,
      render: "list",
      width: 170,
    },
    {
      key: "due_on",
      label: "Due",
      type: "date",
      nullable: true,
      width: 120,
    },
    {
      key: "seen_at",
      label: "Seen",
      type: "datetime",
      width: 170,
    },
  ],
};

function createRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return state / 4_294_967_296;
  };
}

function pick<T>(random: () => number, items: T[]): T {
  return items[Math.floor(random() * items.length)];
}

export function toEditingId(number: number): string {
  return `00000000-0000-7000-9000-${String(number).padStart(12, "0")}`;
}

export function listEditingRows(): GridRow[] {
  const random = createRandom(20261128);
  const start = Date.UTC(2026, 10, 1, 9);
  return Array.from({ length: EDITING_ROW_COUNT }, (_, index) => ({
    id: toEditingId(index + 1),
    number: index + 1,
    title: `${pick(random, VERBS)} ${pick(random, SUBJECTS)}`,
    note: random() < 0.4 ? `Follow up in week ${1 + (index % 9)}` : null,
    owner: pick(random, OWNERS),
    status: pick(random, EDITING_STATUSES).value,
    points: 1 + Math.floor(random() * 13),
    ratio: random() < 0.2 ? null : Math.round(random() * 1000) / 1000,
    budget: (5 + Math.floor(random() * 195)) * 1000,
    done: random() < 0.25,
    tags: TAGS.filter(() => random() < 0.3).map((tag) => tag.value),
    due_on:
      random() < 0.15
        ? null
        : new Date(start + Math.floor(random() * 90) * 86_400_000)
            .toISOString()
            .slice(0, 10),
    seen_at: new Date(
      start + Math.floor(random() * 90 * 24) * 3_600_000,
    ).toISOString(),
  }));
}
