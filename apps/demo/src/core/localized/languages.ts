import type { BaseGridDef } from "@kikstart/filter-grid";
import type { LayoutOption } from "@kikstart/filter-grid-react/ui";

import { TASKS_GRID_DEF } from "../tasks/tasks-grid-def";

export const LANGUAGE_CODES = ["en", "af"] as const;

export type LanguageCode = (typeof LANGUAGE_CODES)[number];

export interface Language {
  code: LanguageCode;
  locale: string;
  name: string;
  title: string;
  languagesLabel: string;
  layouts: Record<LayoutOption["display"], string>;
  fields: Record<string, string>;
  options: Record<string, Record<string, string>>;
  views: Record<string, string>;
}

const ENGLISH: Language = {
  code: "en",
  locale: "en-ZA",
  name: "English",
  title: "Tasks, localized",
  languagesLabel: "Language",
  layouts: { table: "Table", list: "List", board: "Board" },
  fields: {},
  options: {},
  views: {},
};

const AFRIKAANS: Language = {
  code: "af",
  locale: "af-ZA",
  name: "Afrikaans",
  title: "Take, gelokaliseer",
  languagesLabel: "Taal",
  layouts: { table: "Tabel", list: "Lys", board: "Bord" },
  fields: {
    number: "Taak",
    title: "Titel",
    status: "Status",
    team: "Span",
    priority: "Prioriteit",
    assignee: "Toegewys aan",
    budget: "Begroting",
    estimate: "Ure",
    rate: "Tarief",
    blocked: "Geblokkeer",
    labels: "Etikette",
    start_on: "Begin",
    due_at: "Sperdatum",
    rank: "Rang",
    id: "ID",
  },
  options: {
    status: {
      todo: "Te doen",
      doing: "Aan die gang",
      review: "In hersiening",
      done: "Klaar",
    },
    team: {
      platform: "Platform",
      growth: "Groei",
      billing: "Fakturering",
      support: "Ondersteuning",
    },
    priority: { low: "Laag", normal: "Normaal", high: "Hoog" },
    labels: {
      bug: "Fout",
      feature: "Funksie",
      chore: "Roetine",
      customer: "Kliënt",
      urgent: "Dringend",
    },
  },
  views: {
    "high-open": "Hoëprioriteit-take wat nog op werk of hersiening wag",
  },
};

export const LANGUAGES: Language[] = [ENGLISH, AFRIKAANS];

export function getLanguage(code: string): Language | null {
  return LANGUAGES.find((language) => language.code === code) ?? null;
}

export function listLayouts(language: Language): LayoutOption[] {
  return [
    { display: "table", label: language.layouts.table },
    { display: "list", label: language.layouts.list },
    { display: "board", label: language.layouts.board },
  ];
}

export function localizeTasksDef(language: Language): BaseGridDef {
  return {
    ...TASKS_GRID_DEF,
    id: `tasks-${language.code}`,
    fields: TASKS_GRID_DEF.fields.map((field) => ({
      ...field,
      label: language.fields[field.key] ?? field.label,
      options: field.options?.map((option) => ({
        ...option,
        label: language.options[field.key]?.[option.value] ?? option.label,
      })),
    })),
    views: TASKS_GRID_DEF.views?.map((view) => ({
      ...view,
      label: language.views[view.id] ?? view.label,
    })),
  };
}
