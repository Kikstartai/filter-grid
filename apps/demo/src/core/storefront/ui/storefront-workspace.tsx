import { FacetPanel, PagedList } from "@kikstart/filter-grid-react/ui";

import { ByKikstart, SiteBrand } from "@/lib/site-brand";

import { STOREFRONT_FACET_FIELD } from "../storefront-grid-def";
import { StorefrontProvider } from "../storefront-provider";
import {
  decodeStorefrontQuery,
  readStorefrontPage,
} from "../storefront-server";

interface StorefrontWorkspaceProps {
  queryString: string;
}

export async function StorefrontWorkspace({
  queryString,
}: StorefrontWorkspaceProps) {
  const page = await readStorefrontPage(
    decodeStorefrontQuery(new URLSearchParams(queryString)),
  );
  return (
    <div className="workspace storefront" data-source="storefront">
      <header className="workspace-head">
        <SiteBrand />
        <h1>Storefront</h1>
      </header>
      <p className="workspace-note">
        A product list read on the server: Postgres answers the first page in
        the HTML, so it reads without script and links to the next page. With
        script, Load more and the categories ask the same SQL source through a
        GET route.
      </p>
      <StorefrontProvider queryString={queryString} initialPage={page}>
        <div className="workspace-body">
          <FacetPanel field={STOREFRONT_FACET_FIELD} />
          <PagedList titleField="name" badgeField="category" />
        </div>
      </StorefrontProvider>
      <footer className="workspace-foot">
        <ByKikstart />
      </footer>
    </div>
  );
}
