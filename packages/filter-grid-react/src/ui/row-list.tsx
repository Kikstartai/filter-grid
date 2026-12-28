"use client";

import type { ComponentType } from "react";

import { resolveCardContent, type GridRow } from "@kikstart/filter-grid";
import { LIST_ROW_ESTIMATE } from "@kikstart/filter-grid/ui";

import { useFilterGridMeta } from "../provider/filter-grid-context.tsx";
import {
  CardDetails,
  CardTitle,
  CardValue,
  NO_CELLS,
  type CardDrawingProps,
} from "./card-content.tsx";
import type { GridCells } from "./fields.ts";
import { CardActions, type RowFeatureProps } from "./row-features.tsx";
import { RowCheck, type RowSelectionProps } from "./row-selection.tsx";
import { VirtualList } from "./virtual-list.tsx";

const DEFAULT_END_FIELDS = 2;

export interface RowIconProps {
  row: GridRow;
}

export type RowIcon = ComponentType<RowIconProps>;

interface ListRowProps extends CardDrawingProps {
  icon?: RowIcon;
}

function ListRow({
  id,
  row,
  content,
  cells,
  icon: Icon,
  features,
}: ListRowProps) {
  return (
    <div className="fg-list-row">
      <RowCheck id={id} readOrder={features.readOrder} />
      {Icon ? (
        <span className="fg-list-icon" aria-hidden="true">
          <Icon row={row} />
        </span>
      ) : null}
      <div className="fg-list-text">
        <div className="fg-list-title">
          <CardTitle id={id} row={row} features={features}>
            <CardValue field={content.title} row={row} cells={cells} />
          </CardTitle>
        </div>
        <CardDetails
          className="fg-list-end"
          row={row}
          fields={content.details}
          cells={cells}
        />
      </div>
      <CardActions id={id} row={row} features={features} />
    </div>
  );
}

export interface RowListProps extends RowFeatureProps, RowSelectionProps {
  titleField?: string;
  endFields?: string[];
  icon?: RowIcon;
  cells?: GridCells;
}

export function RowList({
  titleField,
  endFields,
  icon,
  cells = NO_CELLS,
  ...rows
}: RowListProps) {
  const { def } = useFilterGridMeta();
  const content = resolveCardContent(def, {
    titleField,
    detailFields: endFields,
    detailLimit: DEFAULT_END_FIELDS,
  });
  return (
    <VirtualList
      {...rows}
      name="list"
      title={content.title}
      maxColumns={1}
      estimate={LIST_ROW_ESTIMATE}
      draw={(item) => (
        <ListRow {...item} content={content} cells={cells} icon={icon} />
      )}
    />
  );
}
