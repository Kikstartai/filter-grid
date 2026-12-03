import type { BaseGridDef, FieldOption, GridRow } from "@kikstart/filter-grid";

export const EDITING_ROW_COUNT = 120;
export const EDITING_FACET_FIELDS = ["status"];
export const EDITING_FILTER_FIELDS = [
  "title",
  "status",
  "owner",
  "tags",
  "done",
  "budget",
  "points",
  "due_on",
];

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

const STATUSES: FieldOption[] = [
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
  fields: [
    {
      key: "number",
      sortable: true,
      label: "Task",
      type: "integer",
      grouping: false,
      width: 80,
      pinned: true,
    },
    {
      key: "title",
      sortable: true,
      filterable: true,
      label: "Title",
      type: "text",
      width: 220,
    },
    {
      key: "note",
      sortable: true,
      label: "Note",
      type: "text",
      nullable: true,
      width: 200,
    },
    {
      key: "owner",
      sortable: true,
      filterable: true,
      label: "Owner",
      type: "text",
      width: 150,
    },
    {
      key: "status",
      sortable: true,
      filterable: true,
      label: "Status",
      type: "enum",
      options: STATUSES,
      width: 120,
      render: "badge",
      tones: { draft: "neutral", active: "info", paused: "warning" },
    },
    {
      key: "points",
      sortable: true,
      filterable: true,
      label: "Points",
      type: "integer",
      width: 90,
    },
    {
      key: "ratio",
      sortable: true,
      label: "Ratio",
      type: "decimal",
      nullable: true,
      width: 90,
    },
    {
      key: "budget",
      sortable: true,
      filterable: true,
      label: "Budget",
      type: "money",
      width: 120,
    },
    {
      key: "done",
      sortable: true,
      filterable: true,
      label: "Done",
      type: "boolean",
      width: 80,
    },
    {
      key: "tags",
      sortable: true,
      filterable: true,
      label: "Tags",
      type: "array",
      options: TAGS,
      maxValues: 3,
      render: "list",
      width: 170,
    },
    {
      key: "due_on",
      sortable: true,
      filterable: true,
      label: "Due",
      type: "date",
      nullable: true,
      width: 120,
    },
    {
      key: "seen_at",
      sortable: true,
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

export function listEditingRows(): GridRow[] {
  const random = createRandom(20261128);
  const start = Date.UTC(2026, 10, 1, 9);
  return Array.from({ length: EDITING_ROW_COUNT }, (_, index) => ({
    id: `00000000-0000-7000-9000-${String(index + 1).padStart(12, "0")}`,
    number: index + 1,
    title: `${pick(random, VERBS)} ${pick(random, SUBJECTS)}`,
    note: random() < 0.4 ? `Follow up in week ${1 + (index % 9)}` : null,
    owner: pick(random, OWNERS),
    status: pick(random, STATUSES).value,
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
