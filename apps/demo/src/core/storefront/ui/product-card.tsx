"use client";

import type { GridCardProps } from "@kikstart/filter-grid-react/ui";

import { CardPair, CardTag, CardText } from "@/lib/demo-card";

export function ProductCard({ row, title }: GridCardProps) {
  return (
    <div className="demo-card" data-product-card={String(row.id)}>
      <div className="demo-card-head">
        <span className="demo-card-eyebrow">
          <CardText field="category" row={row} />
        </span>
        <CardTag field="in_stock" row={row} />
      </div>
      <div className="demo-card-main">
        <h3 className="demo-card-primary">{title}</h3>
        <strong className="demo-card-figure" data-card-figure>
          <CardText field="price" row={row} />
        </strong>
      </div>
      <div className="demo-card-foot">
        <CardPair field="stock" row={row} />
        <CardPair field="added_on" row={row} />
      </div>
    </div>
  );
}
