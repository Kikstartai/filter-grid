"use client";

import type { ReactNode } from "react";

import {
  formatValue,
  type FieldTone,
  type GridRow,
  type GridValue,
  type BaseFieldDef,
} from "@kikstart/filter-grid";

import type { CellRenderer } from "./fields.ts";
import {
  formatCell,
  formatList,
  useCurrency,
  useLocale,
  useMessages,
} from "./messages.tsx";

const LIST_MAX_ITEMS = 3;

export interface BadgeCellProps {
  label: string;
  tone?: FieldTone;
}

export function BadgeCell({ label, tone = "neutral" }: BadgeCellProps) {
  if (label === "") {
    return null;
  }
  return (
    <span className="qg-badge" data-tone={tone}>
      <bdi>{label}</bdi>
    </span>
  );
}

export interface ListCellProps {
  items: string[];
  max?: number;
}

function ListMore({ count }: { count: number }) {
  const messages = useMessages();
  if (count <= 0) {
    return null;
  }
  return (
    <span className="qg-list-more" data-list-more={count}>
      <bdi>{messages.moreItems({ count })}</bdi>
    </span>
  );
}

export function ListCell({ items, max = LIST_MAX_ITEMS }: ListCellProps) {
  const locale = useLocale();
  const shown = items.slice(0, max);
  return (
    <span className="qg-list-cell" title={formatList(locale, items, "unit")}>
      {shown.map((item) => (
        <span key={item} className="qg-list-item">
          <bdi>{item}</bdi>
        </span>
      ))}
      <ListMore count={items.length - shown.length} />
    </span>
  );
}

export interface LinkCellProps {
  href: string;
  external?: boolean;
  children: ReactNode;
}

export function LinkCell({ href, external = false, children }: LinkCellProps) {
  if (!isSafeHref(href)) {
    return <bdi>{children}</bdi>;
  }
  return (
    <a
      className="qg-link-cell"
      href={href}
      target={external ? "_blank" : undefined}
      rel={external ? "noopener noreferrer" : undefined}
    >
      <bdi>{children}</bdi>
    </a>
  );
}

const SAFE_HREF = /^(https?:|mailto:|tel:|\/(?![/\\])|#|\?)/i;
const URL_STRIPPED = /[\t\n\r]/;

// A link built from a row's own value must not become a script or leave the site: browsers read a backslash as a slash and drop tabs and newlines, so "/\evil" and "/\t/evil" both mean "//evil".
export function isSafeHref(href: string | null | undefined): href is string {
  return (
    typeof href === "string" && !URL_STRIPPED.test(href) && SAFE_HREF.test(href)
  );
}

export function createLinkCell(
  toHref: (value: GridValue, row: GridRow) => string | null,
  external = false,
): CellRenderer {
  return (value, row) => {
    const href = toHref(value, row);
    const text = [value ?? []].flat().map(String).join(" ");
    return (
      <LinkCell href={href ?? ""} external={external}>
        {text}
      </LinkCell>
    );
  };
}

export interface FieldCellProps {
  field: BaseFieldDef;
  value: GridValue;
  row: GridRow;
  cell?: CellRenderer | null;
}

export function FieldCell({ field, value, row, cell }: FieldCellProps) {
  const messages = useMessages();
  const locale = useLocale();
  const currency = useCurrency();
  if (cell) {
    return cell(value, row);
  }
  if (field.render === "badge") {
    return (
      <BadgeCell
        label={formatCell(messages, field, value, locale, currency)}
        tone={field.tones?.[String(value)]}
      />
    );
  }
  if (field.render === "list" && Array.isArray(value)) {
    return (
      <ListCell
        items={value.map((item) => formatValue(field, item, locale, currency))}
      />
    );
  }
  return <bdi>{formatCell(messages, field, value, locale, currency)}</bdi>;
}
