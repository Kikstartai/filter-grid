"use client";

import { useEffect, useState, type ReactNode } from "react";

import { FilterGridProvider } from "@kikstart/filter-grid-react";
import {
  FilterGridMessagesProvider,
  type FilterGridMessageOverrides,
} from "@kikstart/filter-grid-react/components";

import { listFieldFilters } from "@/lib/grid-defs";

import { listTaskRows, TASK_FILTER_FIELDS } from "../tasks/tasks-grid-def";
import {
  localizeTasksDef,
  type Language,
  type LanguageCode,
} from "./languages";
import { AF_MESSAGES } from "./messages-af";
import { AR_MESSAGES } from "./messages-ar";

const MESSAGES: Record<LanguageCode, FilterGridMessageOverrides> = {
  en: {},
  af: AF_MESSAGES,
  ar: AR_MESSAGES,
};

interface LocalizedProps {
  language: Language;
  children: ReactNode;
}

// Menus, drawers and date pickers are portalled to the body, outside the workspace that carries lang and dir.
function useDocumentLanguage(language: Language) {
  useEffect(() => {
    const root = document.documentElement;
    const previous = { lang: root.lang, dir: root.dir };
    root.lang = language.locale;
    root.dir = language.dir;
    return () => {
      root.lang = previous.lang;
      root.dir = previous.dir;
    };
  }, [language]);
}

export function LocalizedMessages({ language, children }: LocalizedProps) {
  useDocumentLanguage(language);
  return (
    <FilterGridMessagesProvider
      locale={language.locale}
      currency="USD"
      messages={MESSAGES[language.code]}
    >
      {children}
    </FilterGridMessagesProvider>
  );
}

export function LocalizedQueryProvider({ language, children }: LocalizedProps) {
  const [def] = useState(() => localizeTasksDef(language));
  const [rows] = useState(listTaskRows);
  return (
    <FilterGridProvider
      def={def}
      rows={rows}
      filters={listFieldFilters(def, TASK_FILTER_FIELDS)}
    >
      {children}
    </FilterGridProvider>
  );
}
