"use client";

import { createContext, use, useState, type ReactNode } from "react";

import { defaultQuery, type DataSource } from "@kikstart/filter-grid";
import { createMemorySource } from "@kikstart/filter-grid/memory";
import { FilterGridProvider } from "@kikstart/filter-grid-react";
import { FilterGridMessagesProvider } from "@kikstart/filter-grid-react/components";

import { listFieldFilters } from "@/lib/grid-defs";
import { toGridFunctions } from "@/lib/memory-functions";

import {
  EDITING_EDITABLE_FIELDS,
  EDITING_FILTER_FIELDS,
  EDITING_GRID_DEF,
  listEditingRows,
} from "./editing-grid-def";

const EDITING_FILTERS = listFieldFilters(
  EDITING_GRID_DEF,
  EDITING_FILTER_FIELDS,
);

interface EditingQueryProviderProps {
  children: ReactNode;
}

const EditingSourceContext = createContext<DataSource | null>(null);

export function useEditingSource(): DataSource {
  const source = use(EditingSourceContext);
  if (!source) {
    throw new Error("useEditingSource needs an EditingQueryProvider above it");
  }
  return source;
}

// Writes to the source directly, as another person's save would, so the grid still shows the value it loaded.
export async function changeFirstTitle(source: DataSource): Promise<string> {
  const page = await source.fetchPage(
    defaultQuery(EDITING_GRID_DEF),
    1,
    new AbortController().signal,
  );
  const [row] = page.rows;
  const title = `${String(row.title)} (changed elsewhere)`;
  await source.saveEdits([
    { id: String(row.id), field: "title", value: title, expected: row.title },
  ]);
  return title;
}

export function EditingQueryProvider({ children }: EditingQueryProviderProps) {
  const [source] = useState(() =>
    createMemorySource(EDITING_GRID_DEF, listEditingRows(), {
      editable: EDITING_EDITABLE_FIELDS,
    }),
  );
  const [functions] = useState(() => toGridFunctions(source));
  return (
    <FilterGridMessagesProvider locale="en-US" currency="USD">
      <EditingSourceContext value={source}>
        <FilterGridProvider
          def={EDITING_GRID_DEF}
          server={functions}
          editable={EDITING_EDITABLE_FIELDS}
          filters={EDITING_FILTERS}
        >
          {children}
        </FilterGridProvider>
      </EditingSourceContext>
    </FilterGridMessagesProvider>
  );
}
