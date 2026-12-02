import { defaultQuery, encodeQuery } from "@kikstart/filter-grid";
import { createLinkCell } from "@kikstart/filter-grid-react/components";
import type { GridCells } from "@kikstart/filter-grid-react/ui";

import { TASKS_GRID_DEF } from "../tasks/tasks-grid-def";

function toAssigneeHref(value: string): string {
  const query = encodeQuery(TASKS_GRID_DEF, {
    ...defaultQuery(TASKS_GRID_DEF),
    filters: [{ field: "assignee", op: "any_of", values: [value] }],
  });
  return `/memory?${query.toString()}`;
}

export const FEATURES_CELLS: GridCells = {
  assignee: createLinkCell((value) =>
    value === null ? null : toAssigneeHref(String(value)),
  ),
};
