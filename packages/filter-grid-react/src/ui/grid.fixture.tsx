import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  createGridSource,
  NO_STORAGE,
  readGridQuery,
  withScope,
  type BaseGridDef,
  type DataSource,
  type DataSourceCapabilities,
  type GridRow,
  type GridStorage,
  type GridUrl,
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
import { createGridSession } from "../provider/filter-grid-provider.tsx";
import { TEST_GRID_DEF, TEST_ROWS } from "./fields.fixture.ts";
import { GridLinkProvider, type GridLink } from "./grid-link.tsx";
import { FormatProvider } from "./messages.tsx";

export interface GridFixture {
  def?: BaseGridDef;
  rows?: GridRow[];
  source?: DataSource;
  queryString?: string;
  editable?: string[];
  storage?: GridStorage;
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
  return createGridSession(
    {
      def,
      rows: [],
      editable: fixture.editable,
      initialState: { query: readGridQuery(def, fixture.queryString ?? "") },
      storage: fixture.storage ?? NO_STORAGE,
      children: null,
    },
    source,
    createStillUrl(),
  ).value;
}

// An address that never changes and takes no writes, for a grid that follows only its initial state.
export function createStillUrl(): GridUrl {
  return {
    read: () => "",
    write: () => undefined,
    subscribe: () => () => undefined,
  };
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

// The rows, the count and the totals load before the render, as they would after the first paint: the wait ends once a tick passes with no store changing.
export async function loadValue(value: FilterGridContextValue): Promise<void> {
  const { rows, count, total } = value.state;
  let changed = true;
  for (const store of [rows, count, total]) {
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
