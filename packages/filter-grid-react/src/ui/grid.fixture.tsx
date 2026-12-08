import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  createGridSource,
  listFacetFields,
  NO_PERSISTENCE,
  withScope,
  type BaseGridDef,
  type DataSource,
  type DataSourceCapabilities,
  type GridRow,
  type ViewPersistence,
} from "@kikstart/filter-grid";
import type { PartialMessages } from "@kikstart/filter-grid/messages";
import {
  createMemorySource,
  type MemorySourceOptions,
} from "@kikstart/filter-grid/memory";

import {
  FilterGridContext,
  type FilterGridContextValue,
} from "../provider/filter-grid-context.tsx";
import { createGridValue } from "../provider/filter-grid-provider.tsx";
import { TEST_GRID_DEF, TEST_ROWS } from "./fields.fixture.ts";
import { GridLinkProvider, type GridLink } from "./grid-link.tsx";
import { FormatProvider } from "./messages.tsx";

export interface GridFixture {
  def?: BaseGridDef;
  rows?: GridRow[];
  source?: DataSource;
  queryString?: string;
  editable?: string[];
  viewPersistence?: ViewPersistence;
  locale?: string;
  currency?: string;
  messages?: PartialMessages;
  link?: GridLink;
}

export function createMemoryDataSource(
  def: BaseGridDef,
  rows: GridRow[],
  options: MemorySourceOptions = {},
): DataSource {
  return createGridSource(def, createMemorySource(def, rows, options), {
    holdsAllRows: true,
  });
}

// A memory source with some capabilities changed: its filter ops merge per field, and allows narrows the memory source's own.
export function patchSource(
  patch: Partial<DataSourceCapabilities>,
  def: BaseGridDef = TEST_GRID_DEF,
  rows: GridRow[] = TEST_ROWS,
): DataSource {
  const source = createMemoryDataSource(def, rows);
  const { capabilities } = source;
  const allows = patch.allows ?? (() => true);
  return {
    ...source,
    capabilities: {
      ...capabilities,
      ...patch,
      filterOps: { ...capabilities.filterOps, ...patch.filterOps },
      allows: (query) => allows(query) && capabilities.allows(query),
    },
  };
}

export function createFixtureValue(
  fixture: GridFixture = {},
): FilterGridContextValue {
  const def = fixture.def ?? TEST_GRID_DEF;
  const source = withScope(
    fixture.source ?? createMemoryDataSource(def, fixture.rows ?? TEST_ROWS),
    {},
  );
  return createGridValue(
    {
      def,
      rows: [],
      editable: fixture.editable,
      columnPersistence: NO_PERSISTENCE,
      viewPersistence: fixture.viewPersistence ?? NO_PERSISTENCE,
      children: null,
    },
    source,
    fixture.queryString ?? "",
  );
}

export function renderValue(
  value: FilterGridContextValue,
  element: ReactElement,
  fixture: GridFixture = {},
): string {
  return renderToStaticMarkup(
    <FilterGridContext value={value}>
      <FormatProvider
        messages={fixture.messages}
        locale={fixture.locale}
        currency={fixture.currency}
      >
        <GridLinkProvider link={fixture.link}>{element}</GridLinkProvider>
      </FormatProvider>
    </FilterGridContext>,
  );
}

const SETTLE_TICK_LIMIT = 50;

function nextTick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

// The rows, the count, the totals and the facets load before the render, as they would after the first paint, every facet field watched as a mounted panel would: the wait ends once a tick passes with no store changing.
export async function loadValue(value: FilterGridContextValue): Promise<void> {
  const { rows, count, total, facet } = value.state;
  for (const field of listFacetFields(value.meta.def)) {
    facet.watch(field.key);
  }
  let changed = true;
  for (const store of [rows, count, total, facet]) {
    store.subscribe(() => {
      changed = true;
    });
  }
  for (let tick = 0; changed && tick < SETTLE_TICK_LIMIT; tick += 1) {
    changed = false;
    await nextTick();
    changed ||= rows.getState().status === "loading";
  }
}

export function renderGrid(
  element: ReactElement,
  fixture: GridFixture = {},
): string {
  return renderValue(createFixtureValue(fixture), element, fixture);
}

export async function renderLoaded(
  element: ReactElement,
  fixture: GridFixture = {},
): Promise<string> {
  const value = createFixtureValue(fixture);
  await loadValue(value);
  return renderValue(value, element, fixture);
}
