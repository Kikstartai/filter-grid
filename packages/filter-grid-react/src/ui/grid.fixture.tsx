import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  NO_PERSISTENCE,
  toGridFunctions,
  withScope,
  type BaseGridDef,
  type DataSource,
  type GridRow,
  type ViewPersistence,
} from "@kikstart/filter-grid";
import { createMemorySource } from "@kikstart/filter-grid/memory";

import {
  FilterGridContext,
  type FilterGridContextValue,
} from "../provider/filter-grid-context.tsx";
import { createGridValue } from "../provider/filter-grid-provider.tsx";
import { TEST_GRID_DEF, TEST_ROWS } from "./fields.fixture.ts";
import { FormatProvider, type PartialMessages } from "./messages.tsx";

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
}

export function createFixtureValue(
  fixture: GridFixture = {},
): FilterGridContextValue {
  const def = fixture.def ?? TEST_GRID_DEF;
  const source = withScope(
    fixture.source ?? createMemorySource(def, fixture.rows ?? TEST_ROWS),
    {},
  );
  return createGridValue(
    {
      def,
      server: toGridFunctions(source),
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
        {element}
      </FormatProvider>
    </FilterGridContext>,
  );
}

// The rows, the count, the totals and the facets load before the render, as they would after the first paint.
export async function loadValue(value: FilterGridContextValue): Promise<void> {
  const { rows, count, total, facet } = value.state;
  for (const store of [rows, count, total, facet]) {
    store.subscribe(() => undefined);
  }
  for (let tick = 0; tick < 5; tick += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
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
