"use client";

import type { GridCardProps } from "@kikstart/filter-grid-react/ui";

import {
  CardNote,
  CardPair,
  CardPerson,
  CardPill,
  CardTag,
  CardTags,
  CardText,
  useCardLabel,
} from "@/lib/demo-card";

export function EditingCard({ row, title }: GridCardProps) {
  return (
    <div className="demo-card" data-editing-card={String(row.id)}>
      <div className="demo-card-head">
        <span className="demo-card-eyebrow">
          <bdi>{useCardLabel("number")}</bdi>{" "}
          <CardText field="number" row={row} />
        </span>
        <CardTag field="done" row={row} />
        <CardPill field="status" row={row} />
      </div>
      <div className="demo-card-main">
        <span className="demo-card-primary">{title}</span>
        <strong className="demo-card-figure" data-card-figure>
          <CardText field="budget" row={row} />
        </strong>
      </div>
      <div className="demo-card-sub">
        <CardPair field="points" row={row} />
        <CardPair field="ratio" row={row} />
      </div>
      <CardNote field="note" row={row} />
      <CardTags field="tags" row={row} />
      <div className="demo-card-foot">
        <CardPair field="due_on" row={row} />
        <CardPerson field="owner" row={row} />
      </div>
    </div>
  );
}
