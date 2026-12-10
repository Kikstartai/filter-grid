"use client";

import { useEffect, useState, type ReactNode } from "react";

import { readGridQuery, type BaseGridDef } from "@kikstart/filter-grid";
import type { PartialMessages } from "@kikstart/filter-grid/messages";
import { FilterGridProvider } from "@kikstart/filter-grid-react";

import { listTaskRows, TASK_TRANSITIONS } from "../tasks/tasks-grid-def";
import AF from "./af.json";
import type { Language, LanguageCode } from "./languages";

const MESSAGES: Record<LanguageCode, PartialMessages | undefined> = {
  en: undefined,
  af: AF,
};

interface LocalizedProps {
  language: Language;
  children: ReactNode;
}

interface LocalizedQueryProviderProps extends LocalizedProps {
  def: BaseGridDef;
  queryString: string;
}

// Menus, drawers and date pickers are portalled to the body, outside the workspace that carries lang.
export function LocalizedDocument({ language, children }: LocalizedProps) {
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.lang;
    root.lang = language.locale;
    return () => {
      root.lang = previous;
    };
  }, [language]);
  return children;
}

export function LocalizedQueryProvider({
  language,
  def,
  queryString,
  children,
}: LocalizedQueryProviderProps) {
  const [rows] = useState(listTaskRows);
  return (
    <FilterGridProvider
      def={def}
      rows={rows}
      transitions={TASK_TRANSITIONS}
      locale={language.locale}
      currency="USD"
      messages={MESSAGES[language.code]}
      initialState={{ query: readGridQuery(def, queryString) }}
    >
      {children}
    </FilterGridProvider>
  );
}
