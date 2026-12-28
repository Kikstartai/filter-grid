"use client";

import {
  SegmentedControl,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";

import type { ComponentType, CSSProperties } from "react";

import { isGridViewType, type GridViewType } from "@kikstart/filter-grid";
import type { MessageKey } from "@kikstart/filter-grid/messages";

import {
  useFilterGridActions,
  useFilterGridMeta,
  useFilterGridState,
} from "../provider/filter-grid-context.tsx";
import {
  useCapabilities,
  useEditLock,
  useGridViewType,
} from "../provider/filter-grid-hooks.ts";
import {
  BoardViewIcon,
  CardsViewIcon,
  ListViewIcon,
  TableViewIcon,
} from "./icons.tsx";
import { readGridVariable } from "./layout-paint.ts";
import { useFormat } from "./messages.tsx";
import { MountedIndicator } from "./mounted-indicator.tsx";

interface ViewTypeLook {
  label: MessageKey;
  icon: ComponentType<{ size?: number }>;
}

const LOOKS: Record<GridViewType, ViewTypeLook> = {
  table: { label: "view-type-table", icon: TableViewIcon },
  list: { label: "view-type-list", icon: ListViewIcon },
  cards: { label: "view-type-cards", icon: CardsViewIcon },
  board: { label: "view-type-board", icon: BoardViewIcon },
};

interface ViewTypeItemProps {
  viewType: GridViewType;
  locked: boolean;
}

// A locked type stays focusable, because a disabled button shows no tooltip and the icon has no other visible name. The query store refuses the switch.
function ViewTypeItem({ viewType, locked }: ViewTypeItemProps) {
  const format = useFormat();
  const { label, icon: Icon } = LOOKS[viewType];
  const name = format(label);
  return (
    <Tooltip type="label">
      <TooltipTrigger
        render={
          <SegmentedControlItem
            value={viewType}
            aria-label={name}
            data-view-type={viewType}
            aria-disabled={locked || undefined}
          />
        }
      >
        <Icon size={16} />
      </TooltipTrigger>
      <TooltipContent data-part="view-type-tooltip">
        <bdi>{name}</bdi>
      </TooltipContent>
    </Tooltip>
  );
}

export interface ViewTypeSwitchProps {
  onViewTypeChange?: (viewType: GridViewType) => void;
}

export function ViewTypeSwitch({ onViewTypeChange }: ViewTypeSwitchProps) {
  const format = useFormat();
  const { setViewType } = useFilterGridActions();
  const { query } = useFilterGridState();
  const { def } = useFilterGridMeta();
  const { viewTypes } = useCapabilities();
  const value = useGridViewType();
  const reason = useEditLock();
  if (viewTypes.length < 2) {
    return null;
  }
  return (
    <SegmentedControl
      aria-label={format("viewType")}
      aria-description={reason ?? undefined}
      data-part="view-type-switch"
      style={{
        visibility: readGridVariable(
          def.id,
          "switch",
          "visible",
        ) as CSSProperties["visibility"],
      }}
      value={value}
      onValueChange={(next: string | null) => {
        if (!isGridViewType(next)) {
          return;
        }
        const previous = query.getViewType();
        setViewType(next);
        if (query.getViewType() !== previous) {
          onViewTypeChange?.(next);
        }
      }}
    >
      <MountedIndicator />
      {viewTypes.map((viewType) => (
        <ViewTypeItem
          key={viewType}
          viewType={viewType}
          locked={reason !== null && viewType !== value}
        />
      ))}
    </SegmentedControl>
  );
}
