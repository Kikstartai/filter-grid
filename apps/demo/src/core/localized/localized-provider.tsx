"use client";

import { useEffect, useState, type ReactNode } from "react";

import type { PartialMessages } from "@kikstart/filter-grid/messages";
import { FilterGridProvider } from "@kikstart/filter-grid-react";

import { listTaskRows } from "../tasks/tasks-grid-def";
import AF from "./af.json";
import {
  localizeTasksDef,
  type Language,
  type LanguageCode,
} from "./languages";

const MESSAGES: Record<LanguageCode, PartialMessages | undefined> = {
  en: undefined,
  af: AF,
};

interface LocalizedProps {
  language: Language;
  children: ReactNode;
}

interface LocalizedQueryProviderProps extends LocalizedProps {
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
  queryString,
  children,
}: LocalizedQueryProviderProps) {
  const [def] = useState(() => localizeTasksDef(language));
  const [rows] = useState(listTaskRows);
  return (
    <FilterGridProvider
      def={def}
      rows={rows}
      locale={language.locale}
      currency="USD"
      messages={MESSAGES[language.code]}
      queryString={queryString}
    >
      {children}
    </FilterGridProvider>
  );
}
