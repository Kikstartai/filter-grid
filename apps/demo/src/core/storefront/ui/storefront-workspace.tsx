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
      <StorefrontProvider queryString={queryString} initialPage={page}>
        <StorefrontList />
      </StorefrontProvider>
      <footer className="workspace-foot">
        <ByKikstart />
      </footer>
    </div>
  );
}
