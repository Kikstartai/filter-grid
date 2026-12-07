import {
  FilterPills,
  FilterSidebar,
  FilterSidebarLayout,
  FilterSidebarToggle,
  PagedList,
  SortMenu,
} from "@kikstart/filter-grid-react/ui";

import { ByKikstart, SiteBrand } from "@/lib/site-brand";

import { StorefrontProvider } from "../storefront-provider";
import { readFirstStorefrontPage } from "../storefront-server";

interface StorefrontWorkspaceProps {
  queryString: string;
}

export async function StorefrontWorkspace({
  queryString,
}: StorefrontWorkspaceProps) {
  const page = await readFirstStorefrontPage(queryString);
  return (
    <div className="workspace storefront" data-source="storefront">
      <header className="workspace-head">
        <SiteBrand />
        <h1>Storefront</h1>
      </header>
      <p className="workspace-note">
        A product list read on the server: Postgres answers the first page in
        the HTML, so it reads without script and links to the next page. With
        script, Load more and the filters ask the same SQL source through a GET
        route.
      </p>
      <StorefrontProvider queryString={queryString} initialPage={page}>
        <FilterSidebar>
          <div className="workspace-tools">
            <FilterSidebarToggle />
            <SortMenu />
          </div>
          <div className="workspace-body">
            <FilterSidebarLayout>
              <FilterPills activeOnly />
              <PagedList titleField="name" badgeField="category" />
            </FilterSidebarLayout>
          </div>
        </FilterSidebar>
      </StorefrontProvider>
      <footer className="workspace-foot">
        <ByKikstart />
      </footer>
    </div>
  );
}
