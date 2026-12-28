"use client";

import { createContext, use, type ReactNode } from "react";

import {
  getField,
  getFieldValue,
  type BaseFieldDef,
  type BaseGridDef,
  type GridRow,
} from "@kikstart/filter-grid";
import { formatCell } from "@kikstart/filter-grid/messages";
import { useFormat, useValueFormat } from "@kikstart/filter-grid-react";

const CardDefContext = createContext<BaseGridDef | null>(null);

interface CardDefProviderProps {
  def: BaseGridDef;
  children: ReactNode;
}

export function CardDefProvider({ def, children }: CardDefProviderProps) {
  return <CardDefContext value={def}>{children}</CardDefContext>;
}

export function useCardDef(): BaseGridDef {
  const def = use(CardDefContext);
  if (!def) {
    throw new Error("A card is drawn inside a CardDefProvider");
  }
  return def;
}

function useCardField(key: string): BaseFieldDef {
  const field = getField(useCardDef(), key);
  if (!field) {
    throw new Error(`The card's grid has no ${key} field`);
  }
  return field;
}

function useCardText(key: string, row: GridRow): string {
  const field = useCardField(key);
  const format = useFormat();
  const view = useValueFormat();
  return formatCell(format, field, getFieldValue(field, row), view);
}

export function useCardLabel(key: string): string {
  return useCardField(key).label;
}

interface CardFieldProps {
  field: string;
  row: GridRow;
}

export function CardText({ field, row }: CardFieldProps) {
  return <bdi>{useCardText(field, row)}</bdi>;
}

export function CardPair({ field, row }: CardFieldProps) {
  const label = useCardLabel(field);
  const text = useCardText(field, row);
  if (!text) {
    return null;
  }
  return (
    <span className="demo-card-pair" data-card-field={field}>
      <bdi className="demo-card-label">{label}</bdi> <bdi>{text}</bdi>
    </span>
  );
}

export function CardPill({ field, row }: CardFieldProps) {
  const value = getFieldValue(useCardField(field), row);
  return (
    <span
      className="demo-card-pill"
      data-card-field={field}
      data-value={String(value ?? "")}
    >
      <CardText field={field} row={row} />
    </span>
  );
}

interface CardFlagProps {
  field: string;
  row: GridRow;
  when: unknown;
}

export function CardFlag({ field, row, when }: CardFlagProps) {
  const text = useCardText(field, row);
  const value = getFieldValue(useCardField(field), row);
  if (!text || value !== when) {
    return null;
  }
  return (
    <span
      className="demo-card-flag"
      data-card-field={field}
      data-value={String(value)}
    >
      <bdi>{text}</bdi>
    </span>
  );
}

interface CardTagProps extends CardFieldProps {
  alert?: boolean;
}

export function CardTag({ field, row, alert = false }: CardTagProps) {
  const label = useCardLabel(field);
  if (row[field] !== true) {
    return null;
  }
  return (
    <span
      className={alert ? "demo-card-flag" : "demo-card-tag"}
      data-card-field={field}
    >
      <bdi>{label}</bdi>
    </span>
  );
}

export function CardTags({ field, row }: CardFieldProps) {
  const options = useCardField(field).options ?? [];
  const values = row[field];
  if (!Array.isArray(values) || values.length === 0) {
    return null;
  }
  return (
    <ul className="demo-card-tags" data-card-field={field}>
      {values.map((value) => (
        <li key={String(value)}>
          <bdi>
            {options.find((option) => option.value === value)?.label ??
              String(value)}
          </bdi>
        </li>
      ))}
    </ul>
  );
}

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.slice(0, 1).toUpperCase())
    .join("");
}

export function CardPerson({ field, row }: CardFieldProps) {
  const label = useCardLabel(field);
  const name = useCardText(field, row);
  if (!name) {
    return null;
  }
  return (
    <span className="demo-card-person" data-card-field={field} title={label}>
      <span className="demo-card-avatar" aria-hidden>
        {initialsOf(name)}
      </span>
      <bdi>{name}</bdi>
    </span>
  );
}

export function CardNote({ field, row }: CardFieldProps) {
  const text = useCardText(field, row);
  if (!text) {
    return null;
  }
  return (
    <p className="demo-card-note" data-card-field={field}>
      <bdi>{text}</bdi>
    </p>
  );
}
