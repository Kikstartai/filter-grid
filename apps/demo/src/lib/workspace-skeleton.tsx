import {
  getField,
  listAllowedOps,
  listFacetFields,
  listGridFilters,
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

export function SkeletonTools() {
  return (
    <div className="workspace-tools" aria-hidden="true">
      <span className="skeleton skeleton-count" />
      <span className="workspace-spacer" />
      <span className="skeleton skeleton-switch" />
    </div>
  );
}

export function SkeletonFilters({ def }: SkeletonProps) {
  const grouped = (def.groups?.length ?? 0) > 0;
  return (
    <div className="skeleton-filters" aria-hidden="true">
      <span className="skeleton skeleton-control" data-type="search" />
      <span className="skeleton skeleton-control" data-type="sort" />
      <SkeletonGroup shown={grouped} />
    </div>
  );
}

interface SkeletonGroupProps {
  shown: boolean;
}

function SkeletonGroup({ shown }: SkeletonGroupProps) {
  if (!shown) {
    return null;
  }
  return <span className="skeleton skeleton-control" data-type="group" />;
}

export function SkeletonPills({ def, capabilities }: SkeletonFiltersProps) {
  const shown = listGridFilters(def).filter(
    (filter) =>
      getField(def, filter.field) !== null &&
      !filter.parked &&
      listAllowedOps(capabilities, filter.field).length > 0,
  );
  return (
    <div className="skeleton-pills" aria-hidden="true">
      {shown.map((filter) => (
        <span
          key={filter.field}
          className="skeleton skeleton-control"
          data-type="pill"
        />
      ))}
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
        <SkeletonFilters def={def} />
        <SkeletonPills def={def} capabilities={capabilities} />
        <div className="workspace-main">
          <SkeletonGrid />
        </div>
      </div>
      <SkeletonTotal def={def} />
    </>
  );
}
