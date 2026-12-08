import { Suspense } from "react";

import { listCatalogRows } from "@/core/catalog/catalog-grid-def";
import {
  CatalogItem,
  CatalogItemSkeleton,
} from "@/core/catalog/ui/catalog-item";

export const ensureStatic = "navigation";

export function generateStaticParams() {
  return listCatalogRows().map((row) => ({ id: String(row.id) }));
}

export default function CatalogItemPage({
  params,
}: PageProps<"/components/[id]">) {
  return (
    <Suspense fallback={<CatalogItemSkeleton />}>
      {params.then(({ id }) => (
        <CatalogItem id={id} />
      ))}
    </Suspense>
  );
}
