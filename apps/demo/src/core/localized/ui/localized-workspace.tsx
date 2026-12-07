import Link from "next/link";
import { Suspense } from "react";

import { listGridCapabilities } from "@kikstart/filter-grid";

import { ByKikstart, SiteBrand } from "@/lib/site-brand";
import { GridTools } from "@/lib/demo-grid";
import { WorkspaceParts } from "@/lib/workspace-parts";
import { WorkspaceSkeleton } from "@/lib/workspace-skeleton";

import { TASK_FACET_FIELDS, TASKS_GRID_DEF } from "../../tasks/tasks-grid-def";
import {
  LANGUAGES,
  listLayouts,
  localizeTasksDef,
  type Language,
} from "../languages";
import {
  LocalizedDocument,
  LocalizedQueryProvider,
} from "../localized-provider";
import { LocalizedLayouts } from "./localized-layouts";

interface LocalizedWorkspaceProps {
  language: Language;
}

function LanguageNav({ language }: LocalizedWorkspaceProps) {
  return (
    <nav className="language-nav" aria-label={language.languagesLabel}>
      {LANGUAGES.map((item) => (
        <Link
          key={item.code}
          href={`/localized/${item.code}`}
          lang={item.locale}
          aria-current={item.code === language.code ? "page" : undefined}
        >
          {item.name}
        </Link>
      ))}
    </nav>
  );
}

export function LocalizedSkeleton() {
  return (
    <div className="workspace" data-source="memory">
      <header className="workspace-head">
        <SiteBrand />
      </header>
      <WorkspaceSkeleton
        def={TASKS_GRID_DEF}
        capabilities={listGridCapabilities(TASKS_GRID_DEF, true)}
      />
    </div>
  );
}

export function LocalizedWorkspace({ language }: LocalizedWorkspaceProps) {
  const def = localizeTasksDef(language);
  return (
    <div
      className="workspace"
      lang={language.locale}
      data-source="memory"
      data-language={language.code}
    >
      <header className="workspace-head">
        <SiteBrand />
        <h1>{language.title}</h1>
        <LanguageNav language={language} />
      </header>
      <p className="workspace-note">{language.note}</p>
      <LocalizedDocument language={language}>
        <Suspense
          fallback={
            <WorkspaceSkeleton
              def={def}
              capabilities={listGridCapabilities(def, true)}
            />
          }
        >
          <LocalizedQueryProvider key={language.code} language={language}>
            <WorkspaceParts
              facetFields={TASK_FACET_FIELDS}
              layouts={listLayouts(language)}
              tools={<GridTools />}
            >
              <LocalizedLayouts />
            </WorkspaceParts>
          </LocalizedQueryProvider>
        </Suspense>
      </LocalizedDocument>
      <footer className="workspace-foot">
        <ByKikstart />
      </footer>
    </div>
  );
}
