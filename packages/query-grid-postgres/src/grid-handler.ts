import {
  CSV_BOM,
  CSV_TYPE,
  decodeQuery,
  encodeCsvHeader,
  encodeCsvRows,
  formatProblem,
  getField,
  getReorderField,
  isLaneEdit,
  isTransitionAllowed,
  isValidFieldValue,
  listEditableFields,
  resolveKeyField,
  listExportFields,
  resolveLimits,
  type BaseFieldDef,
  type CellEdit,
  type EditFailure,
  type FieldOption,
  type GridLimits,
  type GridRow,
  type OptionSearch,
  type ProblemParams,
  type SaveEditsResult,
  type SourceLimits,
} from "@kikstart/query-grid";
import { validateCellValue } from "@kikstart/query-grid/edit";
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
} from "@kikstart/query-grid/http";

import {
  getGridCount,
  getNarrowedSizes,
  listFacetCounts,
  listGridGroups,
  listGridPage,
  listGridTotals,
  QUERY_CANCELED,
  walkExportPages,
  type SqlExecutor,
} from "./query-runner.ts";
import {
  buildEditSql,
  listEditFailures,
  type EditCheckRow,
} from "./edit-sql.ts";
import { buildMoveSql, QueryRejected } from "./sql-builder.ts";
import type { PostgresGridDef } from "./storage.ts";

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
}

export interface GridEdit {
  fields: string[];
  authorize?: (
    edits: CellEdit[],
    request: Request,
  ) => EditFailure[] | Promise<EditFailure[]>;
}

export interface GridHandlerConfig {
  def: PostgresGridDef;
  execute: SqlExecutor;
  basePath?: string;
  limits?: Partial<GridLimits>;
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

function readLimit(raw: string | null, limits: GridLimits): number {
  if (raw === null) {
    return limits.pageLimit;
  }
  if (!LIMIT.test(raw) || Number(raw) < 1) {
    throw new QueryRejected("invalid_limit");
  }
  return Number(raw);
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

function resolveStatus(error: QueryRejected): number {
  if (error.error === "transition_refused" || error.error === "move_conflict") {
    return 409;
  }
  return error.error === "not_found" ? 404 : 400;
}

// Only a JSON body is read: a form post from another site cannot carry that content type without a preflight.
async function readJson(request: Request): Promise<unknown> {
  const type = request.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith(JSON_TYPE)) {
    return null;
  }
  return request.json().catch(() => null);
}

async function readMove(
  def: PostgresGridDef,
  request: Request,
): Promise<MoveBody> {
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
    throw new QueryRejected("invalid_value", "invalid_value", {
      field: resolveKeyField(def),
    });
  }
  const lane = def.laneField;
  if (
    typeof to !== "string" ||
    (lane !== undefined && !isValidFieldValue(def, lane, to))
  ) {
    throw new QueryRejected("invalid_value", "invalid_value", {
      field: lane ?? "to",
    });
  }
  return { id, to };
}

function isRowId(def: PostgresGridDef, value: unknown): value is string {
  return (
    typeof value === "string" &&
    isValidFieldValue(def, resolveKeyField(def), value)
  );
}

// A key is kept in the form Postgres prints it, so two spellings of one row are one row and an answer matches its edit exactly.
function normalizeRowId(def: PostgresGridDef, value: string): string {
  const type = getField(def, resolveKeyField(def))?.type;
  if (type === "id") {
    return value.toLowerCase();
  }
  return type === "integer" ? BigInt(value).toString() : value;
}

async function readReorder(
  def: PostgresGridDef,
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
    throw new QueryRejected("invalid_value", "invalid_value", {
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
    throw new QueryRejected("invalid_value", "invalid_value", {
      field: laneField ?? "lane",
    });
  }
  return { id, after, before, lane };
}

// A lane change always goes through the application's hook, so its checks and side effects run; a failed place write after it leaves the row in its new lane at a valid order value.
async function moveRow(
  def: PostgresGridDef,
  execute: SqlExecutor,
  moves: GridMoves | undefined,
  move: ReorderBody,
): Promise<GridRow[]> {
  if (move.lane !== undefined) {
    if (!moves) {
      throw new QueryRejected("not_found");
    }
    await moves.change(move.id, move.lane);
  }
  const changed = await execute<GridRow>(buildMoveSql(def, move));
  if (changed.length === 0) {
    throw new QueryRejected("move_conflict");
  }
  return changed;
}

const EXPECTED_TOLERATED = [
  "required",
  "not_an_option",
  "too_many_values",
  "repeated_value",
];

function isCellEdit(value: unknown): value is CellEdit {
  const edit = (value ?? {}) as Partial<CellEdit>;
  return (
    typeof edit.id === "string" &&
    typeof edit.field === "string" &&
    edit.value !== undefined &&
    edit.expected !== undefined
  );
}

async function readEdits(
  def: PostgresGridDef,
  request: Request,
  editLimit: number,
): Promise<CellEdit[]> {
  const body = (await readJson(request)) as Partial<EditBody> | null;
  const edits = body?.edits;
  const refuse = (field: string) =>
    new QueryRejected("invalid_value", "invalid_value", { field });
  if (!Array.isArray(edits) || !edits.every(isCellEdit)) {
    throw refuse("edits");
  }
  if (edits.length > editLimit) {
    throw new QueryRejected("too_many_edits", "too_many_edits", {
      max: editLimit,
    });
  }
  const cells = new Set<string>();
  return edits.map((edit) => {
    if (!isRowId(def, edit.id)) {
      throw refuse(resolveKeyField(def));
    }
    const id = normalizeRowId(def, edit.id);
    const cell = JSON.stringify([id, edit.field]);
    if (cells.has(cell)) {
      throw refuse(edit.field);
    }
    cells.add(cell);
    return {
      id,
      field: edit.field,
      value: edit.value,
      expected: edit.expected,
    };
  });
}

function listEditable(config: GridHandlerConfig): string[] {
  const { def, edit, moves } = config;
  const lane = moves !== undefined && edit?.authorize !== undefined;
  return listEditableFields(def, edit?.fields ?? []).filter(
    (key) => lane || !isLaneEdit(def, key),
  );
}

// A lane edit is one UPDATE and never calls moves.change, so the lane field edits only when the application also passes authorize, where its own lane rules run.
function validateEdits(
  def: PostgresGridDef,
  editable: string[],
  transitions: [string, string][],
  edits: CellEdit[],
): EditFailure[] {
  return edits.flatMap((edit): EditFailure[] => {
    const { id, field: key } = edit;
    const refuse = (code: string): EditFailure[] => [
      { id, field: key, code, params: { field: key } },
    ];
    const field = getField(def, key);
    if (!field || !editable.includes(key)) {
      return refuse("not_editable");
    }
    const problem = validateCellValue(field, edit.value);
    if (problem) {
      return [{ id, field: key, ...problem }];
    }
    const expected =
      edit.expected === null ? null : validateCellValue(field, edit.expected);
    if (expected && !EXPECTED_TOLERATED.includes(expected.code)) {
      throw new QueryRejected("invalid_value", "invalid_value", {
        field: key,
      });
    }
    if (
      isLaneEdit(def, key) &&
      !isTransitionAllowed(transitions, edit.expected, edit.value)
    ) {
      return [
        {
          id,
          field: key,
          code: "transition_refused",
          params: { field: key, to: String(edit.value) },
        },
      ];
    }
    return [];
  });
}

async function saveEdits(
  config: GridHandlerConfig,
  request: Request,
  editLimit: number,
): Promise<SaveEditsResult> {
  const { def, execute, moves, edit } = config;
  const edits = await readEdits(def, request, editLimit);
  if (edits.length === 0) {
    return { saved: true };
  }
  const editable = listEditable(config);
  const lane = edits.some((item) => isLaneEdit(def, item.field));
  const transitions =
    lane && moves ? await moves.transitions(request.signal) : [];
  const refused = validateEdits(def, editable, transitions, edits);
  if (refused.length > 0) {
    return { saved: false, failures: refused };
  }
  const denied = (await edit?.authorize?.(edits, request)) ?? [];
  if (denied.length > 0) {
    return { saved: false, failures: denied };
  }
  const sql = buildEditSql(def, edits);
  const rows = await execute<EditCheckRow>(sql);
  const failures = listEditFailures(sql, edits, rows);
  return failures.length > 0 ? { saved: false, failures } : { saved: true };
}

function listExportColumns(
  def: PostgresGridDef,
  raw: string | null,
): BaseFieldDef[] {
  if (raw === null) {
    return listExportFields(def);
  }
  const keys = raw.split(COLUMNS_SEPARATOR).filter(Boolean);
  const stray = keys.find((key) => !getField(def, key));
  if (stray !== undefined || keys.length === 0) {
    throw new QueryRejected("invalid_value", "unknown_field", {
      field: stray ?? COLUMNS_PARAM,
    });
  }
  return listExportFields(def, keys);
}

function toFileName(id: string): string {
  return `${id.replace(/[^a-z0-9_-]/gi, "_")}.csv`;
}

// The first page is read before the response exists, so a refusal is still a 400 with its code and only a later failure has to end the stream.
async function exportResponse(
  def: PostgresGridDef,
  fields: BaseFieldDef[],
  pages: AsyncGenerator<GridRow[]>,
  report: (error: unknown) => void,
): Promise<Response> {
  const encoder = new TextEncoder();
  const first = await pages.next();
  const head = `${CSV_BOM}${encodeCsvHeader(fields)}${encodeCsvRows(fields, first.done ? [] : first.value)}`;
  let sent = false;
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (!sent) {
        sent = true;
        controller.enqueue(encoder.encode(head));
        return;
      }
      try {
        const next = await pages.next();
        if (next.done) {
          controller.close();
          return;
        }
        controller.enqueue(encoder.encode(encodeCsvRows(fields, next.value)));
      } catch (error) {
        report(error);
        controller.error(error);
      }
    },
    cancel: () => {
      void pages.return(undefined);
    },
  });
  return new Response(body, {
    headers: {
      "content-type": CSV_TYPE,
      "content-disposition": `attachment; filename="${toFileName(def.id)}"`,
      "cache-control": "no-store",
    },
  });
}

export function createGridHandler(config: GridHandlerConfig): GridHandler {
  const { def, execute } = config;
  const limits = resolveLimits(config.limits);
  const report = config.onError ?? ((error: unknown) => console.error(error));

  const answer = async (route: Route, request: Request): Promise<unknown> => {
    const params = new URL(request.url).searchParams;
    const { signal } = request;
    switch (route) {
      case "page":
        return listGridPage(
          def,
          execute,
          decodeQuery(def, params),
          readLimit(params.get(LIMIT_PARAM), limits),
          signal,
          limits,
        );
      case "count":
        return getGridCount(
          def,
          execute,
          decodeQuery(def, params),
          params.get(EXACT_PARAM) === "1",
          signal,
          limits,
        );
      case "total":
        return listGridTotals(
          def,
          execute,
          decodeQuery(def, params),
          signal,
          limits,
        );
      case "facets":
        return listFacetCounts(def, execute, decodeQuery(def, params), signal);
      case "options":
        if (!config.options) {
          throw new QueryRejected("not_found");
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
        return listGridGroups(
          def,
          execute,
          decodeQuery(def, params),
          signal,
          limits,
        );
      case "narrowed":
        return getNarrowedSizes(
          def,
          execute,
          decodeQuery(def, params),
          signal,
          limits,
        );
      case "limits": {
        const editable = listEditable(config);
        const declared: SourceLimits =
          editable.length > 0 ? { ...limits, editable } : limits;
        return declared;
      }
      case "export":
        if (limits.exportLimit === 0) {
          throw new QueryRejected("not_found");
        }
        return exportResponse(
          def,
          listExportColumns(def, params.get(COLUMNS_PARAM)),
          walkExportPages(
            def,
            execute,
            decodeQuery(def, params),
            signal,
            limits,
          ),
          (error) => {
            if (!signal.aborted) {
              report(error);
            }
          },
        );
      case "transitions":
        if (!config.moves) {
          throw new QueryRejected("not_found");
        }
        return config.moves.transitions(signal);
      case "lane": {
        if (!config.moves) {
          throw new QueryRejected("not_found");
        }
        const move = await readMove(def, request);
        return config.moves.change(move.id, move.to);
      }
      case "order": {
        if (!getReorderField(def)) {
          throw new QueryRejected("not_found");
        }
        const move = await readReorder(def, request);
        return moveRow(def, execute, config.moves, move);
      }
      case "edit":
        if (!config.edit) {
          throw new QueryRejected("not_found");
        }
        return saveEdits(config, request, limits.editLimit);
    }
  };

  return async (request) => {
    const route = resolveRoute(new URL(request.url).pathname, config.basePath);
    if (route === null) {
      return errorResponse(404, "not_found");
    }
    const posts = route !== "page" && POST_ROUTES.includes(route);
    if (request.method !== (posts ? "POST" : "GET")) {
      return errorResponse(405, "method_not_allowed");
    }
    const started = performance.now();
    try {
      const body = await answer(route, request);
      if (body instanceof Response) {
        return body;
      }
      return Response.json(body, {
        headers: {
          "server-timing": `db;dur=${(performance.now() - started).toFixed(1)}`,
          "cache-control": "no-store",
        },
      });
    } catch (error) {
      if (request.signal.aborted) {
        if (!isAbortError(error, request.signal)) {
          report(error);
        }
        return new Response(null, { status: CLIENT_CLOSED_REQUEST });
      }
      if (error instanceof QueryRejected) {
        return errorResponse(
          resolveStatus(error),
          error.error,
          error.code,
          error.params,
        );
      }
      report(error);
      return errorResponse(500, "internal");
    }
  };
}
