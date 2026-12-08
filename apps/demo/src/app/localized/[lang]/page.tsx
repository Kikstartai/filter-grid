import { notFound } from "next/navigation";
import { Suspense } from "react";

import { getLanguage, LANGUAGE_CODES } from "@/core/localized/languages";
import {
  LocalizedSkeleton,
  LocalizedWorkspace,
} from "@/core/localized/ui/localized-workspace";
import type { SearchParams } from "@/lib/query-string";

export const ensureStatic = "shell";

interface LocalizedRouteProps {
  code: string;
  searchParams: Promise<SearchParams>;
}

export function generateStaticParams() {
  return LANGUAGE_CODES.map((lang) => ({ lang }));
}

function LocalizedRoute({ code, searchParams }: LocalizedRouteProps) {
  const language = getLanguage(code);
  if (!language) {
    notFound();
  }
  return <LocalizedWorkspace language={language} searchParams={searchParams} />;
}

export default function LocalizedPage({
  params,
  searchParams,
}: PageProps<"/localized/[lang]">) {
  return (
    <Suspense fallback={<LocalizedSkeleton />}>
      {params.then(({ lang }) => (
        <LocalizedRoute code={lang} searchParams={searchParams} />
      ))}
    </Suspense>
  );
}
