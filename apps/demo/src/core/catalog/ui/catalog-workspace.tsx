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
      <p className="workspace-note">
        A count, a sort control, the filter pills and the grid, or a list of the
        catalog&apos;s own cards, each placed by hand: every part reads one
        client grid&apos;s provider over sixty rows in a constant, with no
        server and no requests.
      </p>
      <CatalogGrid />
    </div>
  );
}
