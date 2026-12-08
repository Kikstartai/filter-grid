import { SiteBrand } from "@/lib/site-brand";

import { CatalogGrid } from "./catalog-grid";

export function CatalogWorkspace() {
  return (
    <div className="workspace" data-source="memory">
      <header className="workspace-head">
        <SiteBrand />
        <div className="workspace-title">
          <h1>Composed by hand</h1>
        </div>
      </header>
      <CatalogGrid />
    </div>
  );
}
