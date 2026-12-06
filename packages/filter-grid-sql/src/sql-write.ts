import {
  INTEGER,
  UUID,
  type BaseFieldDef,
  type CellEdit,
  type MoveKeyType,
  type MoveWrite,
  type Problem,
} from "@kikstart/filter-grid";

import { identifier, quoteName } from "./sql.ts";

export interface SqlTransitions {
  relation: string;
  from: string;
  to: string;
}

export interface EditsWrite {
  type: "edits";
  edits: CellEdit[];
}

export interface MoveWriteList {
  type: "move";
  writes: MoveWrite[];
}

// Every write the SQL source runs, a save or a move, as the application's authorize hook sees it.
export type SqlWrite = EditsWrite | MoveWriteList;

export type SqlAuthorize = (
  write: SqlWrite,
) => Problem | null | Promise<Problem | null>;

export interface WriteFunctionOptions {
  name: string;
  returns: string;
  schema: string;
  transitions: SqlTransitions | null;
  roles: string[];
}

// The body is dollar-quoted with the first tag it does not hold, so no option can close the quote.
export function pickDollarQuote(body: string): string {
  let tag = "$function$";
  for (let at = 1; body.includes(tag); at += 1) {
    tag = `$function${at}$`;
  }
  return tag;
}

export function literal(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

export function textArray(values: string[]): string {
  return `ARRAY[${values.map(literal).join(", ")}]::text[]`;
}

// The key test is core's isMoveKey printed: the same pattern, so a value the database cannot cast never reaches a cast.
export function printKeyTest(keyType: MoveKeyType, value: string): string {
  switch (keyType) {
    case "id":
      return `${value} ~* ${literal(UUID.source)}`;
    case "integer":
      return `${value} ~ ${literal(INTEGER.source)}`;
    case "text":
      return `${value} <> ''`;
    default: {
      const unknown: never = keyType;
      throw new Error(`unknown key type ${String(unknown)}`);
    }
  }
}

// Core's isLaneStepAllowed printed: staying in the lane is no step, and a step is allowed when the transitions hold it, or, when the application keeps none, when it leads from one of the lane field's options to another.
export function printLaneStep(
  lane: BaseFieldDef,
  transitions: SqlTransitions | null,
  from: string,
  to: string,
): string {
  if (transitions === null) {
    const list = textArray((lane.options ?? []).map((option) => option.value));
    return `(${from} = ${to} OR (${from} = ANY(${list}) AND ${to} = ANY(${list})))`;
  }
  const relation = quoteName(transitions.relation);
  const before = identifier(transitions.from);
  const after = identifier(transitions.to);
  return `(${from} = ${to} OR EXISTS (SELECT 1 FROM ${relation} x WHERE x.${before}::text = ${from} AND x.${after}::text = ${to}))`;
}

export function printGrants(name: string, roles: string[]): string {
  const grants = roles.map(
    (role) =>
      `GRANT EXECUTE ON FUNCTION ${name}(jsonb) TO ${quoteName(role)};\n`,
  );
  return `REVOKE ALL ON FUNCTION ${name}(jsonb) FROM PUBLIC;\n${grants.join("")}`;
}
