"use client";

import type { GridCardProps } from "@kikstart/filter-grid-react/ui";

import {
  CardFlag,
  CardPair,
  CardPerson,
  CardPill,
  CardTag,
  CardTags,
  CardText,
  useCardLabel,
} from "@/lib/demo-card";

export function TaskCard({ row, title }: GridCardProps) {
  return (
    <div className="demo-card" data-task-card={String(row.id)}>
      <div className="demo-card-head">
        <span className="demo-card-eyebrow">
          <bdi>{useCardLabel("number")}</bdi>{" "}
          <CardText field="number" row={row} />
        </span>
        <CardTag field="blocked" row={row} alert />
        <CardFlag field="priority" row={row} when="high" />
        <CardPill field="status" row={row} />
      </div>
      <div className="demo-card-main">
        <span className="demo-card-primary">{title}</span>
        <strong className="demo-card-figure" data-card-figure>
          <CardText field="budget" row={row} />
        </strong>
      </div>
      <div className="demo-card-sub">
        <CardText field="team" row={row} />
        <CardPair field="estimate" row={row} />
      </div>
      <CardTags field="labels" row={row} />
      <div className="demo-card-foot">
        <CardPair field="due_at" row={row} />
        <CardPerson field="assignee" row={row} />
      </div>
    </div>
  );
}
