"use client";

import type { ComponentType, CSSProperties } from "react";

import {
  COLUMN_DEFAULT_WIDTH,
  getFieldValue,
  resolveCardContent,
  type BaseFieldDef,
  type GridRow,
} from "@kikstart/filter-grid";
import { formatCell } from "@kikstart/filter-grid/messages";
import { LIST_ROW_ESTIMATE } from "@kikstart/filter-grid/ui";

import { useFilterGridMeta } from "../provider/filter-grid-context.tsx";
import {
  CardTitle,
  CardValue,
  NO_CELLS,
  type CardDrawingProps,
} from "./card-content.tsx";
import type { GridCells } from "./fields.ts";
import { useFormat, useValueFormat } from "./messages.tsx";
import { CardActions, type RowFeatureProps } from "./row-features.tsx";
import { RowCheck, type RowSelectionProps } from "./row-selection.tsx";
import { VirtualList } from "./virtual-list.tsx";

const DEFAULT_END_FIELDS = 2;

export interface RowIconProps {
  row: GridRow;
}

export type RowIcon = ComponentType<RowIconProps>;

interface ListEndProps {
  row: GridRow;
  fields: BaseFieldDef[];
  cells: GridCells;
}

// Each value is as wide as its table column, so the values line up down the list; a blank one keeps its place, unseen and unread.
function ListEnd({ row, fields, cells }: ListEndProps) {
  const format = useFormat();
  const view = useValueFormat();
  return (
    <dl className="fg-list-end">
      {fields.map((field) => {
        const blank = !formatCell(
          format,
          field,
          getFieldValue(field, row),
          view,
        );
        return (
          <div
            key={field.key}
            className="fg-list-value"
            data-blank={blank ? "" : undefined}
            style={
              {
                "--fg-list-value": `${field.width ?? COLUMN_DEFAULT_WIDTH}px`,
              } as CSSProperties
            }
          >
            <dt>
              <bdi>{field.label}:</bdi>
            </dt>
            <dd>
              <CardValue field={field} row={row} cells={cells} />
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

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
  const format = useFormat();
  const view = useValueFormat();
  const { title } = content;
  // A blank title would leave nothing to press, so the row's name stands in for it.
  const blank =
    !cells[title.key] &&
    !formatCell(format, title, getFieldValue(title, row), view);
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
            {blank ? (
              <bdi>{features.labelOf(row)}</bdi>
            ) : (
              <CardValue field={title} row={row} cells={cells} />
            )}
          </CardTitle>
        </div>
        <ListEnd row={row} fields={content.details} cells={cells} />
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
