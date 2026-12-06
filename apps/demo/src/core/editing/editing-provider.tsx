"use client";

import { createContext, use, useState, type ReactNode } from "react";

import { defaultQuery } from "@kikstart/filter-grid";
import {
  createMemorySource,
  type MemoryFunctions,
} from "@kikstart/filter-grid/memory";
import { FilterGridProvider } from "@kikstart/filter-grid-react";

import {
  EDITING_EDITABLE_FIELDS,
  EDITING_GRID_DEF,
  listEditingRows,
} from "./editing-grid-def";

interface EditingQueryProviderProps {
  children: ReactNode;
}

const EditingSourceContext = createContext<MemoryFunctions | null>(null);

export function useEditingSource(): MemoryFunctions {
  const source = use(EditingSourceContext);
  if (!source) {
    throw new Error("useEditingSource needs an EditingQueryProvider above it");
  }
  return source;
}

// Writes to the source directly, as another person's save would, so the grid still shows the value it loaded.
export async function changeFirstTitle(
  source: MemoryFunctions,
): Promise<string> {
  const page = await source.rows(
    { ...defaultQuery(EDITING_GRID_DEF), limit: 1 },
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
  return (
    <EditingSourceContext value={source}>
      <FilterGridProvider
        locale="en-US"
        currency="USD"
        def={EDITING_GRID_DEF}
        server={source}
        editable={EDITING_EDITABLE_FIELDS}
      >
        {children}
      </FilterGridProvider>
    </EditingSourceContext>
  );
}
