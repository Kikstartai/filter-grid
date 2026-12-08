import { formatValue, getField } from "@kikstart/filter-grid";
import Link from "next/link";
import { notFound } from "next/navigation";

import { SiteBrand } from "@/lib/site-brand";

import {
  CATALOG_FORMAT,
  CATALOG_GRID_DEF,
  getCatalogRow,
} from "../catalog-grid-def";

const DETAIL_FIELDS = ["category", "price", "stock"];

interface CatalogItemProps {
  id: string;
}

export function CatalogItem({ id }: CatalogItemProps) {
  const row = getCatalogRow(id);
  if (!row) {
    notFound();
  }
  const fields = DETAIL_FIELDS.flatMap(
    (key) => getField(CATALOG_GRID_DEF, key) ?? [],
  );
  return (
    <main className="page-message" data-catalog-item={id}>
      <SiteBrand />
      <h1>{String(row.name)}</h1>
      <dl className="catalog-item-fields">
        {fields.map((field) => (
          <div key={field.key}>
            <dt>{field.label}</dt>
            <dd data-catalog-field={field.key}>
              <bdi>
                {formatValue(field, row[field.key] ?? null, CATALOG_FORMAT)}
              </bdi>
            </dd>
          </div>
        ))}
      </dl>
      <Link className="page-message-action" href="/components">
        Back to the catalog
      </Link>
    </main>
  );
}

export function CatalogItemSkeleton() {
  return (
    <main className="page-message">
      <SiteBrand />
    </main>
  );
}
