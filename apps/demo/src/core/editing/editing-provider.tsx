"use client";

import { createContext, use, useState, type ReactNode } from "react";

import { defaultQuery, type GridRow } from "@kikstart/filter-grid";
import {
  createMemorySource,
  type MemoryFunctions,
} from "@kikstart/filter-grid/memory";
import { FilterGridProvider } from "@kikstart/filter-grid-react";

import {
  EDITING_EDITABLE_FIELDS,
  EDITING_GRID_DEF,
  listEditingRows,
  toEditingId,
} from "./editing-grid-def";

interface EditingQueryProviderProps {
  children: ReactNode;
}

const EditingSourceContext = createContext<MemoryFunctions | null>(null);
const SaveCountContext = createContext(0);

// How many saves the grid and the row panel have sent, so the page can show that a Save is one request.
export function useSaveCount(): number {
  return use(SaveCountContext);
}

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

export interface TaskDraft {
  title: string;
  owner: string;
  status: string;
  points: number;
}

async function readNextNumber(source: MemoryFunctions): Promise<number> {
  const page = await source.rows(
    {
      ...defaultQuery(EDITING_GRID_DEF),
      sort: [{ field: "number", direction: "desc" }],
      limit: 1,
    },
    new AbortController().signal,
  );
  return Number(page.rows[0]?.number ?? 0) + 1;
}

export async function writeTask(
  source: MemoryFunctions,
  draft: TaskDraft,
  row: GridRow | null,
): Promise<GridRow> {
  if (row) {
    const [written] = await source.writeRows([{ id: row.id, ...draft }]);
    return written;
  }
  const number = await readNextNumber(source);
  const [written] = await source.writeRows([
    {
      id: toEditingId(number),
      number,
      ...draft,
      note: null,
      ratio: null,
      budget: 0,
      done: false,
      tags: [],
      due_on: null,
      seen_at: new Date().toISOString(),
    },
  ]);
  return written;
}

export function EditingQueryProvider({ children }: EditingQueryProviderProps) {
  const [source] = useState(() =>
    createMemorySource(EDITING_GRID_DEF, listEditingRows(), {
      editable: EDITING_EDITABLE_FIELDS,
    }),
  );
  const [saveCount, setSaveCount] = useState(0);
  const [server] = useState<MemoryFunctions>(() => ({
    ...source,
    saveEdits: (edits) => {
      setSaveCount((count) => count + 1);
      return source.saveEdits(edits);
    },
  }));
  return (
    <EditingSourceContext value={source}>
      <SaveCountContext value={saveCount}>
        <FilterGridProvider
          locale="en-US"
          currency="USD"
          def={EDITING_GRID_DEF}
          server={server}
          editable={EDITING_EDITABLE_FIELDS}
        >
          {children}
        </FilterGridProvider>
      </SaveCountContext>
    </EditingSourceContext>
  );
}
