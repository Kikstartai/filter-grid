import { useEffect } from "react";

import { decodeTip, type CellTip } from "@kikstart/filter-grid/edit";
import type { SheetLink } from "@kikstart/filter-grid/ui";

interface AnchoredController {
  open: (details: { payload: CellTip; anchor: HTMLElement }) => unknown;
  close: () => void;
}

export function useAnchoredTip(
  controller: AnchoredController,
  sheet: SheetLink,
  target: string | null,
): void {
  useEffect(() => {
    const tip = target === null ? null : decodeTip(target);
    const anchor = tip ? sheet.getCellElement(tip) : null;
    if (!tip || !anchor) {
      controller.close();
      return;
    }
    void controller.open({ payload: tip, anchor });
  }, [controller, sheet, target]);
}
