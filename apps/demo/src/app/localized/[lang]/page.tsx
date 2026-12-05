import { notFound } from "next/navigation";
import { Suspense } from "react";

import { getLanguage, LANGUAGE_CODES } from "@/core/localized/languages";
import {
  LocalizedSkeleton,
  LocalizedWorkspace,
} from "@/core/localized/ui/localized-workspace";

export const ensureStatic = "navigation";

interface LocalizedRouteProps {
  code: string;
}

export function generateStaticParams() {
  return LANGUAGE_CODES.map((lang) => ({ lang }));
}

function LocalizedRoute({ code }: LocalizedRouteProps) {
  const language = getLanguage(code);
  if (!language) {
    notFound();
  }
  return <LocalizedWorkspace language={language} />;
}

export default function LocalizedPage({
  params,
}: PageProps<"/localized/[lang]">) {
  return (
    <Suspense fallback={<LocalizedSkeleton />}>
      {params.then(({ lang }) => (
        <LocalizedRoute code={lang} />
      ))}
    </Suspense>
  );
}
