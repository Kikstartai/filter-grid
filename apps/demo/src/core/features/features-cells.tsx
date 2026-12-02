import { createLinkCell } from "@kikstart/query-grid-react/components";
import type { GridCells } from "@kikstart/query-grid-react/ui";

export const FEATURES_CELLS: GridCells = {
  assignee: createLinkCell((value) =>
    value === null
      ? null
      : `/memory?f.assignee.any_of=${encodeURIComponent(String(value))}`,
  ),
};
