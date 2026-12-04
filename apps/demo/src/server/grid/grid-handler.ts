import {
  CSV_TYPE,
  decodeQuery,
  formatProblem,
  getField,
  getReorderField,
  isValidFieldValue,
  resolveKeyField,
  SourceError,
  type CellEdit,
  type EditFailure,
  type FieldOption,
  type GridRow,
  type OptionSearch,
  type ProblemParams,
} from "@kikstart/filter-grid";
import {
  createSqlSource,
  QUERY_CANCELED,
  resolveSqlLimits,
  type SqlExecutor,
  type SqlGridDef,
  type SqlLimits,
} from "@kikstart/filter-grid-sql";
import {
  COLUMNS_PARAM,
  COLUMNS_SEPARATOR,
  EXACT_PARAM,
  LIMIT_PARAM,
  POST_ROUTES,
  SUB_ROUTES,
  type EditBody,
  type ErrorBody,
  type MoveBody,
  type ReorderBody,
  type SubRoute,
} from "@/lib/grid-protocol";

type Route = "page" | SubRoute;

function isAbortError(error: unknown, signal: AbortSignal): boolean {
  const { name, code } = (error ?? {}) as { name?: string; code?: string };
  return (
    error === signal.reason || name === "AbortError" || code === QUERY_CANCELED
  );
}

const LIMIT = /^\d{1,9}$/;
const JSON_TYPE = "application/json";
const CLIENT_CLOSED_REQUEST = 499;

export interface GridMoves {
  transitions: (signal: AbortSignal) => Promise<[string, string][]>;
  change: (id: string, to: string) => Promise<GridRow>;
  reorder?: (move: ReorderBody) => Promise<GridRow[]>;
}

export interface GridEdit {
  fields: string[];
  authorize?: (edits: CellEdit[]) => EditFailure[] | Promise<EditFailure[]>;
}

export interface GridHandlerConfig {
  def: SqlGridDef;
  execute: SqlExecutor;
  basePath?: string;
  options?: (
    field: string,
    search: OptionSearch,
    signal: AbortSignal,
  ) => Promise<FieldOption[]>;
  moves?: GridMoves;
  edit?: GridEdit;
  onError?: (error: unknown) => void;
}

export type GridHandler = (request: Request) => Promise<Response>;

function resolveRoute(pathname: string, basePath?: string): Route | null {
  const path = pathname.replace(/\/+$/, "");
  if (basePath === undefined) {
    const last = path.slice(path.lastIndexOf("/") + 1);
    return SUB_ROUTES.find((route) => route === last) ?? "page";
  }
  const base = basePath.replace(/\/+$/, "");
  if (path === base) {
    return "page";
  }
  if (!path.startsWith(`${base}/`)) {
    return null;
  }
  const rest = path.slice(base.length + 1);
  return SUB_ROUTES.find((route) => route === rest) ?? null;
}

function readLimit(raw: string | null, limits: SqlLimits): number {
  if (raw === null) {
    return limits.pageLimit;
  }
  if (!LIMIT.test(raw) || Number(raw) < 1) {
    throw new SourceError("invalid_limit");
  }
  return Number(raw);
}

// Every answer the client receives is stamped in one place; a copy, because a Response's own headers may be immutable.
function withTiming(response: Response, started: number): Response {
  const headers = new Headers(response.headers);
  headers.set(
    "server-timing",
    `db;dur=${(performance.now() - started).toFixed(1)}`,
  );
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function errorResponse(
  status: number,
  error: string,
  code: string = error,
  params: ProblemParams = {},
): Response {
  const body: ErrorBody = {
    error,
    message: formatProblem(code, params),
    code,
    params,
  };
  return Response.json(body, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function resolveStatus(error: SourceError): number {
  if (error.code === "transition_refused" || error.code === "move_conflict") {
    return 409;
  }
  return error.code === "not_found" ? 404 : 400;
}

// Only a JSON body is read: a form post from another site cannot carry that content type without a preflight.
async function readJson(request: Request): Promise<unknown> {
  const type = request.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith(JSON_TYPE)) {
    return null;
  }
  return request.json().catch(() => null);
}

async function readMove(def: SqlGridDef, request: Request): Promise<MoveBody> {
  const body = (await readJson(request)) as {
    id?: unknown;
    to?: unknown;
  } | null;
  const id = body?.id;
  const to = body?.to;
  if (
    typeof id !== "string" ||
    !isValidFieldValue(def, resolveKeyField(def), id)
  ) {
    throw new SourceError("invalid_value", {
      field: resolveKeyField(def),
    });
  }
  const lane = def.laneField;
  if (
    typeof to !== "string" ||
    (lane !== undefined && !isValidFieldValue(def, lane, to))
  ) {
    throw new SourceError("invalid_value", {
      field: lane ?? "to",
    });
  }
  return { id, to };
}

function isRowId(def: SqlGridDef, value: unknown): value is string {
  return (
    typeof value === "string" &&
    isValidFieldValue(def, resolveKeyField(def), value)
  );
}

// A key is kept in the form Postgres prints it, so two spellings of one row are one row and an answer matches its edit exactly.
function normalizeRowId(def: SqlGridDef, value: string): string {
  const type = getField(def, resolveKeyField(def))?.type;
  if (type === "id") {
    return value.toLowerCase();
  }
  return type === "integer" ? BigInt(value).toString() : value;
}

async function readReorder(
  def: SqlGridDef,
  request: Request,
): Promise<ReorderBody> {
  const body = (await readJson(request)) as {
    id?: unknown;
    after?: unknown;
    before?: unknown;
    lane?: unknown;
  } | null;
  const [id, after, before] = [body?.id, body?.after, body?.before].map(
    (value) => (isRowId(def, value) ? normalizeRowId(def, value) : null),
  );
  const given = [body?.after, body?.before].filter(
    (value) => value !== undefined && value !== null,
  );
  const neighbours = [after, before].filter((value) => value !== null);
  const valid =
    id !== null &&
    neighbours.length > 0 &&
    neighbours.length === given.length &&
    after !== before &&
    !neighbours.includes(id);
  if (!valid) {
    throw new SourceError("invalid_value", {
      field: resolveKeyField(def),
    });
  }
  const lane = body?.lane;
  if (lane === undefined) {
    return { id, after, before };
  }
  const laneField = def.laneField;
  if (
    typeof lane !== "string" ||
    laneField === undefined ||
    !isValidFieldValue(def, laneField, lane)
  ) {
    throw new SourceError("invalid_value", {
      field: laneField ?? "lane",
    });
  }
  return { id, after, before, lane };
}

// A lane change always goes through the application's change hook, so its checks and side effects run before the application places the row.
async function moveRow(
  change: GridMoves["change"],
  reorder: NonNullable<GridMoves["reorder"]>,
  move: ReorderBody,
): Promise<GridRow[]> {
  if (move.lane !== undefined) {
    await change(move.id, move.lane);
  }
  const changed = await reorder(move);
  if (changed.length === 0) {
    throw new SourceError("move_conflict");
  }
  return changed;
}

function toFileName(id: string): string {
  return `${id.replace(/[^a-z0-9_-]/gi, "_")}.csv`;
}

function readColumns(raw: string | null): string[] | null {
  return raw === null ? null : raw.split(COLUMNS_SEPARATOR).filter(Boolean);
}

export function createGridHandler(config: GridHandlerConfig): GridHandler {
  const { def, edit, moves } = config;
  const limits = resolveSqlLimits(def);
  const report = config.onError ?? ((error: unknown) => console.error(error));
  const functions = createSqlSource(def, config.execute, {
    edit: edit && {
      fields: edit.fields,
      transitions: moves?.transitions,
      authorize: edit.authorize,
    },
  });

  const answer = async (route: Route, request: Request): Promise<unknown> => {
    const params = new URL(request.url).searchParams;
    const { signal } = request;
    switch (route) {
      case "page":
        return functions.rows(
          {
            ...decodeQuery(def, params),
            limit: readLimit(params.get(LIMIT_PARAM), limits),
          },
          signal,
        );
      case "count":
        return functions.count?.(
          {
            ...decodeQuery(def, params),
            exact: params.get(EXACT_PARAM) === "1",
          },
          signal,
        );
      case "total":
        return functions.totals?.(decodeQuery(def, params), signal) ?? [];
      case "facets":
        return functions.facets?.(decodeQuery(def, params), signal) ?? [];
      case "options":
        if (!config.options) {
          throw new SourceError("not_found");
        }
        return config.options(
          params.get("field") ?? "",
          {
            query: params.get("query") ?? undefined,
            value: params.get("value") ?? undefined,
          },
          signal,
        );
      case "groups":
        return functions.groups?.(decodeQuery(def, params), signal);
      case "export": {
        if (!functions.export) {
          throw new SourceError("not_found");
        }
        const csv = await functions.export(
          {
            ...decodeQuery(def, params),
            columns: readColumns(params.get(COLUMNS_PARAM)),
          },
          signal,
        );
        return new Response(String(csv), {
          headers: {
            "content-type": CSV_TYPE,
            "content-disposition": `attachment; filename="${toFileName(def.id)}"`,
            "cache-control": "no-store",
          },
        });
      }
      case "transitions":
        if (!moves) {
          throw new SourceError("not_found");
        }
        return moves.transitions(signal);
      case "lane": {
        if (!moves) {
          throw new SourceError("not_found");
        }
        const move = await readMove(def, request);
        return moves.change(move.id, move.to);
      }
      case "order": {
        if (!getReorderField(def) || !moves?.reorder) {
          throw new SourceError("not_found");
        }
        const move = await readReorder(def, request);
        return moveRow(moves.change, moves.reorder, move);
      }
      case "edit": {
        if (!functions.saveEdits) {
          throw new SourceError("not_found");
        }
        const body = (await readJson(request)) as Partial<EditBody> | null;
        return functions.saveEdits(body?.edits ?? (null as never));
      }
    }
  };

  const respond = async (request: Request): Promise<Response> => {
    const route = resolveRoute(new URL(request.url).pathname, config.basePath);
    if (route === null) {
      return errorResponse(404, "not_found");
    }
    const posts = route !== "page" && POST_ROUTES.includes(route);
    if (request.method !== (posts ? "POST" : "GET")) {
      return errorResponse(405, "method_not_allowed");
    }
    try {
      const body = await answer(route, request);
      if (body instanceof Response) {
        return body;
      }
      return Response.json(body, { headers: { "cache-control": "no-store" } });
    } catch (error) {
      if (request.signal.aborted) {
        if (!isAbortError(error, request.signal)) {
          report(error);
        }
        return new Response(null, { status: CLIENT_CLOSED_REQUEST });
      }
      if (error instanceof SourceError) {
        return errorResponse(
          resolveStatus(error),
          error.code,
          error.code,
          error.params,
        );
      }
      report(error);
      return errorResponse(500, "internal");
    }
  };

  return async (request) => {
    const started = performance.now();
    const response = await respond(request);
    return response.status === CLIENT_CLOSED_REQUEST
      ? response
      : withTiming(response, started);
  };
}
