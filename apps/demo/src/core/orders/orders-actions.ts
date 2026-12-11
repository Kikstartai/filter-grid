"use server";

import type { GridRow, MoveIntent, Problem } from "@kikstart/filter-grid";
import { sql } from "drizzle-orm";

import { getWriterDb } from "@/lib/db/drizzle";
import { callMoveFunction } from "@/lib/db/grid-writes";
import { toGridProblem } from "@/lib/grid-route";

// The move function checks the list and writes it as one statement, so a refusal is the database's own, answered as a problem.
export async function moveOrders(
  intent: MoveIntent,
): Promise<GridRow[] | Problem> {
  try {
    return await callMoveFunction(
      getWriterDb(),
      sql`move_orders`,
      intent.writes,
    );
  } catch (error) {
    return toGridProblem(error);
  }
}
