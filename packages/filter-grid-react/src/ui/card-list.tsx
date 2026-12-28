"use client";

import { resolveCardContent } from "@kikstart/filter-grid";
import { CARD_ESTIMATE, DEFAULT_CARD_COLUMNS } from "@kikstart/filter-grid/ui";

import { useFilterGridMeta } from "../provider/filter-grid-context.tsx";
import {
  CardBadge,
  CardDetails,
  CardTitle,
  CardValue,
  CustomCardFrame,
  NO_CELLS,
  type CardDrawingProps,
  type GridCard,
} from "./card-content.tsx";
import type { GridCells } from "./fields.ts";
import { CardActions, type RowFeatureProps } from "./row-features.tsx";
import { RowCheck, type RowSelectionProps } from "./row-selection.tsx";
import { VirtualList } from "./virtual-list.tsx";

interface ListCardProps extends CardDrawingProps {
  card?: GridCard;
}

function ListCard({ id, row, content, cells, card, features }: ListCardProps) {
  const { title, badge, details } = content;
  if (card) {
    return (
      <div className="fg-card fg-card-custom">
        <CustomCardFrame id={id} row={row} card={card} features={features}>
          <CardValue field={title} row={row} cells={cells} />
        </CustomCardFrame>
      </div>
    );
  }
  return (
    <div className="fg-card">
      <div className="fg-card-head">
        <RowCheck id={id} readOrder={features.readOrder} />
        <div className="fg-card-title">
          <CardTitle id={id} row={row} features={features}>
            <bdi>{title.label}</bdi>{" "}
            <CardValue field={title} row={row} cells={cells} />
          </CardTitle>
        </div>
        <CardBadge field={badge} row={row} cells={cells} />
        <CardActions id={id} row={row} features={features} />
      </div>
      <CardDetails row={row} fields={details} cells={cells} />
    </div>
  );
}

export interface CardListProps extends RowFeatureProps, RowSelectionProps {
  titleField?: string;
  badgeField?: string;
  card?: GridCard;
  cells?: GridCells;
  maxColumns?: number;
}

export function CardList({
  titleField,
  badgeField,
  card,
  cells = NO_CELLS,
  maxColumns = DEFAULT_CARD_COLUMNS,
  ...rows
}: CardListProps) {
  const { def } = useFilterGridMeta();
  const content = resolveCardContent(def, { titleField, badgeField });
  return (
    <VirtualList
      {...rows}
      name="cards"
      title={content.title}
      maxColumns={maxColumns}
      estimate={CARD_ESTIMATE}
      draw={(item) => (
        <ListCard {...item} content={content} cells={cells} card={card} />
      )}
    />
  );
}
