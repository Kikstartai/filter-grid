import {
  encodeQuery,
  SourceError,
  type BaseGridDef,
  type GridFunctions,
  type QueryState,
} from "@kikstart/filter-grid";

import {
  COLUMNS_PARAM,
  COLUMNS_SEPARATOR,
  EXACT_PARAM,
  LIMIT_PARAM,
  type EditBody,
  type ErrorBody,
  type MoveBody,
  type ReorderBody,
  type SubRoute,
} from "./grid-protocol";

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

// The demo's functions for a server grid: each one calls the demo's own route with the page URL's query format.
export function createGridClient(
  def: BaseGridDef,
  basePath: string,
): GridFunctions {
  const filterParams = (query: QueryState) =>
    encodeQuery(def, { ...query, cursor: null });
  const route = (name: SubRoute) => `${basePath}/${name}`;
  return {
    rows: (query, signal) => {
      const params = encodeQuery(def, query);
      params.set(LIMIT_PARAM, String(query.limit));
      return readJson(`${basePath}?${params}`, { signal });
    },
    count: (query, signal) => {
      const params = filterParams(query);
      if (query.exact) {
        params.set(EXACT_PARAM, "1");
      }
      return readJson(`${route("count")}?${params}`, { signal });
    },
    totals: (query, signal) =>
      readJson(`${route("total")}?${filterParams(query)}`, { signal }),
    facets: (query, signal) =>
      readJson(`${route("facets")}?${filterParams(query)}`, { signal }),
    options: (field, search, signal) => {
      const params = new URLSearchParams({ field });
      if (search.query) {
        params.set("query", search.query);
      }
      if (search.value) {
        params.set("value", search.value);
      }
      return readJson(`${route("options")}?${params}`, { signal });
    },
    groups: (query, signal) =>
      readJson(`${route("groups")}?${filterParams(query)}`, { signal }),
    export: async (query, signal) => {
      const params = filterParams(query);
      if (query.columns) {
        params.set(COLUMNS_PARAM, query.columns.join(COLUMNS_SEPARATOR));
      }
      const response = await request(`${route("export")}?${params}`, {
        signal,
      });
      return response.text();
    },
    transitions: (signal) => readJson(route("transitions"), { signal }),
    changeLane: (id, to) => {
      const body: MoveBody = { id, to };
      return readJson(route("lane"), postJson(body));
    },
    reorderRow: ({ id, after, before, lane }) => {
      const body: ReorderBody = { id, after, before, lane };
      return readJson(route("order"), postJson(body));
    },
    saveEdits: (edits) => {
      const body: EditBody = { edits };
      return readJson(route("edit"), postJson(body));
    },
  };
}
