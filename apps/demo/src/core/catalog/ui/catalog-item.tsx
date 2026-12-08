import { formatValue, getField } from "@kikstart/filter-grid";
import Link from "next/link";
import { notFound } from "next/navigation";

import { SiteBrand } from "@/lib/site-brand";

import { CATALOG_GRID_DEF, getCatalogRow } from "../catalog-grid-def";

const DETAIL_FIELDS = ["category", "price", "stock"];
const VIEW = { locale: "en-US", currency: "USD", timeZone: "UTC" };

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
    <main className="catalog-item" data-catalog-item={id}>
      <header className="workspace-head">
        <SiteBrand />
        <h1>{String(row.name)}</h1>
      </header>
      <dl className="catalog-item-fields">
        {fields.map((field) => (
          <div key={field.key}>
            <dt>{field.label}</dt>
            <dd data-catalog-field={field.key}>
              <bdi>{formatValue(field, row[field.key] ?? null, VIEW)}</bdi>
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
    <main className="catalog-item">
      <header className="workspace-head">
        <SiteBrand />
      </header>
    </main>
  );
}
