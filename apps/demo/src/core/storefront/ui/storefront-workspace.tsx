import { ByKikstart, SiteBrand } from "@/lib/site-brand";

import { StorefrontProvider } from "../storefront-provider";
import { readFirstStorefrontPage } from "../storefront-server";
import { StorefrontList } from "./storefront-list";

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
        <div className="workspace-title">
          <h1>Storefront</h1>
        </div>
      </header>
      <p className="workspace-note">
        A product list read on the server: Postgres answers the first page in
        the HTML, so it reads without script and links to the next page. With
        script, Load more and the filters ask the same SQL source through a GET
        route.
      </p>
      <StorefrontProvider queryString={queryString} initialPage={page}>
        <StorefrontList />
      </StorefrontProvider>
      <footer className="workspace-foot">
        <ByKikstart />
      </footer>
    </div>
  );
}
