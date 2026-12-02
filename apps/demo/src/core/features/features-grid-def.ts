import type { BaseGridDef } from "@kikstart/filter-grid";

import { TASKS_GRID_DEF } from "../tasks/tasks-grid-def";

export const FEATURES_ORDER_FIELD = "rank";

export const FEATURES_GRID_DEF: BaseGridDef = {
  ...TASKS_GRID_DEF,
  id: "features",
  defaultSort: [{ field: FEATURES_ORDER_FIELD, direction: "asc" }],
};
