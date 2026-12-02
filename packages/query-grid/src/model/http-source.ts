import type {
  CountResult,
  DataSource,
  FacetCount,
  GroupsResult,
  PageResult,
  TotalResult,
} from "./data-source.ts";
import type { FieldOption, GridRow } from "./grid-def.ts";
import type { QueryState } from "./query-state.ts";
import type { NarrowedResult } from "./capabilities.ts";
import { CSV_BOM } from "./csv.ts";
import { SourceError, type Problem } from "./problems.ts";
import { withLiteralFilters } from "./literal-filters.ts";
import { encodeQuery } from "./query-url.ts";
import { gridDefCapabilities } from "./indexes.ts";
import type { IndexedGridDef } from "./grid-def.ts";
import type { EditBody, SaveEditsResult } from "./edits.ts";
import type { SourceLimits } from "./limits.ts";
import { createRowMatcher } from "./match-row.ts";
import { listSearchFields } from "./grid-def.ts";

export const SUB_ROUTES = [
  "count",
  "total",
  "facets",
  "options",
  "groups",
  "narrowed",
  "limits",
  "export",
  "transitions",
  "lane",
  "order",
  "edit",
] as const;

export const POST_ROUTES: readonly SubRoute[] = ["lane", "order", "edit"];

export type SubRoute = (typeof SUB_ROUTES)[number];

export const LIMIT_PARAM = "limit";
export const EXACT_PARAM = "exact";
export const COLUMNS_PARAM = "columns";
export const COLUMNS_SEPARATOR = ",";

export interface ErrorBody extends Problem {
  error: string;
  message: string;
}

export interface MoveBody {
  id: string;
  to: string;
}

export interface ReorderBody {
  id: string;
  after: string | null;
  before: string | null;
  lane?: string;
}

async function request(url: string, init: RequestInit): Promise<Response> {
  const response = await fetch(url, init);
  if (!response.ok) {
    const body = (await response
      .json()
      .catch(() => null)) as Partial<ErrorBody> | null;
    if (!body?.code) {
      throw new SourceError("request_failed", { status: response.status });
    }
    throw new SourceError(body.code, body.params ?? {});
  }
  return response;
}

async function readJson<T>(url: string, init: RequestInit): Promise<T> {
  return (await (await request(url, init)).json()) as T;
}

function postJson(body: object): RequestInit {
  return {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  };
}

export function createHttpSource(
  def: IndexedGridDef,
  basePath: string,
): DataSource {
  const capabilities = gridDefCapabilities(def);
  const filterParams = (query: QueryState) =>
    encodeQuery(def, { ...query, cursor: null });
  const route = (name: SubRoute) => `${basePath}/${name}`;
  return withLiteralFilters(def, {
    capabilities,
    fetchPage: (query, limit, signal) => {
      const params = encodeQuery(def, query);
      params.set(LIMIT_PARAM, String(limit));
      return readJson<PageResult>(`${basePath}?${params}`, { signal });
    },
    fetchCount: (query, exact, signal) => {
      const params = filterParams(query);
      if (exact) {
        params.set(EXACT_PARAM, "1");
      }
      return readJson<CountResult>(`${route("count")}?${params}`, { signal });
    },
    fetchTotals: (query, signal) =>
      readJson<TotalResult[]>(`${route("total")}?${filterParams(query)}`, {
        signal,
      }),
    fetchFacets: (query, signal) =>
      readJson<FacetCount[]>(`${route("facets")}?${filterParams(query)}`, {
        signal,
      }),
    fetchOptions: (field, search, signal) => {
      const params = new URLSearchParams({ field });
      if (search.query) {
        params.set("query", search.query);
      }
      if (search.value) {
        params.set("value", search.value);
      }
      return readJson<FieldOption[]>(`${route("options")}?${params}`, {
        signal,
      });
    },
    fetchGroups: (query, signal) =>
      readJson<GroupsResult>(`${route("groups")}?${filterParams(query)}`, {
        signal,
      }),
    fetchNarrowed: (query, signal) =>
      readJson<NarrowedResult>(`${route("narrowed")}?${filterParams(query)}`, {
        signal,
      }),
    fetchLimits: (signal) =>
      readJson<SourceLimits>(route("limits"), { signal }),
    fetchExport: async (query, { columns }, signal) => {
      const params = filterParams(query);
      if (columns) {
        params.set(COLUMNS_PARAM, columns.join(COLUMNS_SEPARATOR));
      }
      const response = await request(`${route("export")}?${params}`, {
        signal,
      });
      const text = await response.text();
      return text.startsWith(CSV_BOM) ? text : `${CSV_BOM}${text}`;
    },
    fetchTransitions: (signal) =>
      readJson<[string, string][]>(route("transitions"), { signal }),
    changeLane: (id, to) => {
      const body: MoveBody = { id, to };
      return readJson<GridRow>(route("lane"), postJson(body));
    },
    reorderRow: ({ id, after, before, lane }) => {
      const body: ReorderBody = { id, after, before, lane };
      return readJson<GridRow[]>(route("order"), postJson(body));
    },
    saveEdits: (edits) => {
      const body: EditBody = { edits };
      return readJson<SaveEditsResult>(route("edit"), postJson(body));
    },
    matchesRow: (query, row) =>
      createRowMatcher(def, query, listSearchFields(def))(row),
  });
}
