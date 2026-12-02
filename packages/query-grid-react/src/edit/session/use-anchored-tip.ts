import { useEffect } from "react";

import { decodeTip, type CellTip } from "./cell-tip.ts";
import type { SheetLink } from "./sheet-link.ts";

interface AnchoredController<T> {
  open: (details: { payload: T; anchor: HTMLElement }) => unknown;
  close: () => void;
}

export function useAnchoredTip<T>(
  controller: AnchoredController<T>,
  sheet: SheetLink,
  target: string | null,
  toPayload: (tip: CellTip) => T,
): void {
  useEffect(() => {
    const tip = target === null ? null : decodeTip(target);
    const anchor = tip ? sheet.getCellElement(tip) : null;
    if (!tip || !anchor) {
      controller.close();
      return;
    }
    void controller.open({ payload: toPayload(tip), anchor });
  }, [controller, sheet, target, toPayload]);
}
