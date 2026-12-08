import Link from "next/link";
import { Suspense } from "react";

import { listGridCapabilities, type BaseGridDef } from "@kikstart/filter-grid";

import { toQueryString, type SearchParams } from "@/lib/query-string";
import { ByKikstart, SiteBrand } from "@/lib/site-brand";
import { SkeletonHead, WorkspaceHead } from "@/lib/workspace-head";
import { WorkspaceParts } from "@/lib/workspace-parts";
import { WorkspaceSkeleton } from "@/lib/workspace-skeleton";

import { TASKS_GRID_DEF } from "../../tasks/tasks-grid-def";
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
  searchParams: Promise<SearchParams>;
}

interface LocalizedGridProps extends LocalizedWorkspaceProps {
  def: BaseGridDef;
}

async function LocalizedGrid({
  language,
  searchParams,
  def,
}: LocalizedGridProps) {
  return (
    <LocalizedQueryProvider
      key={language.code}
      language={language}
      def={def}
      queryString={toQueryString(await searchParams)}
    >
      <WorkspaceHead title={language.title}>
        <LanguageNav language={language} />
      </WorkspaceHead>
      <p className="workspace-note">{language.note}</p>
      <WorkspaceParts layouts={listLayouts(language)}>
        <LocalizedLayouts def={def} />
      </WorkspaceParts>
    </LocalizedQueryProvider>
  );
}

function LanguageNav({ language }: { language: Language }) {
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

export function LocalizedWorkspace({
  language,
  searchParams,
}: LocalizedWorkspaceProps) {
  const def = localizeTasksDef(language);
  return (
    <div
      className="workspace"
      lang={language.locale}
      data-source="memory"
      data-language={language.code}
    >
      <LocalizedDocument language={language}>
        <Suspense
          fallback={
            <>
              <SkeletonHead title={language.title}>
                <LanguageNav language={language} />
              </SkeletonHead>
              <p className="workspace-note">{language.note}</p>
              <WorkspaceSkeleton
                def={def}
                capabilities={listGridCapabilities(def, true)}
              />
            </>
          }
        >
          <LocalizedGrid
            language={language}
            searchParams={searchParams}
            def={def}
          />
        </Suspense>
      </LocalizedDocument>
      <footer className="workspace-foot">
        <ByKikstart />
      </footer>
    </div>
  );
}
