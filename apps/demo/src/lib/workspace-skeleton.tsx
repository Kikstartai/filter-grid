import {
  getField,
  listAllowedOps,
  listFacetFields,
  listGridFilters,
  resolveFilterType,
  type BaseGridDef,
  type DataSourceCapabilities,
} from "@kikstart/filter-grid";

const GRID_ROWS = Array.from({ length: 14 }, (_, index) => index);
const FACET_ROWS = Array.from({ length: 8 }, (_, index) => index);

interface SkeletonProps {
  def: BaseGridDef;
}

interface SkeletonFiltersProps extends SkeletonProps {
  capabilities: DataSourceCapabilities;
}

interface SkeletonControlProps {
  type: string;
  shown: boolean;
}

function SkeletonControl({ type, shown }: SkeletonControlProps) {
  if (!shown) {
    return null;
  }
  return <span className="skeleton skeleton-control" data-type={type} />;
}

export function SkeletonTools() {
  return (
    <div className="workspace-tools" aria-hidden="true">
      <span className="skeleton skeleton-count" />
      <span className="workspace-spacer" />
      <span className="skeleton skeleton-switch" />
    </div>
  );
}

export function SkeletonFilters({ def, capabilities }: SkeletonFiltersProps) {
  const shown = listGridFilters(def).flatMap((filter) => {
    const field = getField(def, filter.field);
    const offered =
      field !== null &&
      !filter.parked &&
      listAllowedOps(capabilities, filter.field).length > 0;
    return offered ? [field] : [];
  });
  return (
    <div className="skeleton-filters" aria-hidden="true">
      <span className="skeleton skeleton-control" data-type="search" />
      {shown.map((field) => (
        <span
          key={field.key}
          className="skeleton skeleton-control"
          data-type={resolveFilterType(field)}
        />
      ))}
      <SkeletonControl type="combine" shown={capabilities.combineOr} />
      <span className="skeleton skeleton-control" data-type="sort" />
    </div>
  );
}

export function SkeletonChips() {
  return (
    <div className="workspace-chips" aria-hidden="true">
      <span className="skeleton skeleton-control" data-type="chip" />
      <span className="skeleton skeleton-control" data-type="chip" />
    </div>
  );
}

function SkeletonFacets({ def }: SkeletonProps) {
  if (listFacetFields(def).length === 0) {
    return null;
  }
  return (
    <div className="skeleton-facets" aria-hidden="true">
      {FACET_ROWS.map((row) => (
        <span key={row} className="skeleton skeleton-line" />
      ))}
    </div>
  );
}

export function SkeletonGrid() {
  return (
    <div className="skeleton-grid" aria-hidden="true">
      <span className="skeleton skeleton-grid-status" />
      <div className="skeleton-grid-box">
        <span className="skeleton skeleton-grid-head" />
        {GRID_ROWS.map((row) => (
          <span key={row} className="skeleton skeleton-grid-row" />
        ))}
      </div>
    </div>
  );
}

function SkeletonTotal({ def }: SkeletonProps) {
  if (!def.totalFields?.length) {
    return null;
  }
  return (
    <div className="workspace-total" aria-hidden="true">
      <span className="skeleton skeleton-total" />
    </div>
  );
}

export function WorkspaceSkeleton({ def, capabilities }: SkeletonFiltersProps) {
  return (
    <>
      <SkeletonTools />
      <div
        className="workspace-body"
        data-skeleton="workspace"
        role="status"
        aria-label="The grid is on its way"
      >
        <SkeletonFacets def={def} />
        <SkeletonFilters def={def} capabilities={capabilities} />
        <SkeletonChips />
        <div className="workspace-main">
          <SkeletonGrid />
        </div>
      </div>
      <SkeletonTotal def={def} />
    </>
  );
}
