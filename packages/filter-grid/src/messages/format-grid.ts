import { formatValue, type ValueFormat } from "../model/format.ts";
import { resolveSortType } from "../model/grid-filters.ts";
import type { ChipValue, FieldChip, FilterChip } from "../model/chips.ts";
import {
  getField,
  getFieldLabel,
  isManualOrderField,
  type BaseFieldDef,
  type BaseGridDef,
  type FieldOption,
  type GridValue,
  type Sort,
  type SortDirection,
} from "../model/grid-def.ts";
import {
  getFilterValueType,
  isFilterOp,
  listFixedValues,
  resolveFilterType,
  type FilterOp,
} from "../model/operators.ts";
import type { Problem } from "../model/problems.ts";
import type { UnavailableReason } from "../model/query-actions.ts";
import type { Format, MessageKey } from "./format-message.ts";

export interface ChipValueItem {
  id: string;
  label: string;
}

export interface ChipItem {
  id: string;
  type: string;
  label: string;
  values?: ChipValueItem[];
  removable: boolean;
}

export function formatOpLabel(
  format: Format,
  field: BaseFieldDef,
  op: FilterOp,
): string {
  const key = `ops.${resolveFilterType(field)}.${op}` as MessageKey;
  const label = format(key);
  return label === key ? op : label;
}

// A period the messages do not name reads as its key.
export function formatPeriod(format: Format, period: string): string {
  const key = `periods.${period}` as const;
  const label = format(key);
  return label === key ? period : label;
}

export function formatBoolean(format: Format, value: GridValue): string {
  return format(
    value === true || value === "true" ? "boolean-true" : "boolean-false",
  );
}

// A yes/no field filters on its two fixed values, labelled from the catalogue, unless the def gives options of its own.
export function withBooleanOptions(
  field: BaseFieldDef,
  format: Format,
): BaseFieldDef {
  if (field.type !== "boolean" || field.options) {
    return field;
  }
  const options: FieldOption[] = (listFixedValues(field) ?? []).map(
    (value) => ({
      value,
      label: formatBoolean(format, value),
    }),
  );
  return { ...field, options };
}

export function formatCell(
  format: Format,
  field: BaseFieldDef,
  value: GridValue,
  view: ValueFormat,
): string {
  if (field.type === "boolean" && value !== null) {
    return formatBoolean(format, value);
  }
  return formatValue(field, value, view);
}

export function formatRows(format: Format, count: number): string {
  return format("rows", { count });
}

export function formatLoaded(
  format: Format,
  rows: number,
  pages: number | undefined,
): string {
  const text = formatRows(format, rows);
  if (pages === undefined) {
    return format("loaded", { rows: text });
  }
  return format("loaded-in-pages", { rows: text, pages });
}

export function formatSortLabel(
  format: Format,
  def: BaseGridDef,
  key: string,
): string {
  return isManualOrderField(def, key)
    ? format("manual-order")
    : getFieldLabel(def, key);
}

export function formatReason(
  formatGridProblem: (problem: Problem) => string,
  reason: UnavailableReason,
): string {
  return formatGridProblem({
    code: reason.code,
    params: {
      ...(reason.field ? { field: reason.field } : {}),
      ...(reason.op ? { op: reason.op } : {}),
    },
  });
}

function formatChipValue(
  format: Format,
  value: ChipValue,
  boolean: boolean,
): string {
  if (value.value === null) {
    return format("blank-value");
  }
  return boolean ? formatBoolean(format, value.value) : (value.text ?? "");
}

interface ChipOperands {
  opCode: FilterOp;
  op: string;
  first: string | null;
  second: string | null;
}

function readChipOperands(
  format: Format,
  def: BaseGridDef,
  chip: FieldChip,
): ChipOperands {
  const field = getField(def, chip.field);
  const text = field !== null && resolveFilterType(field) === "text";
  const [first = null, second = null] = chip.operands.map((operand) =>
    operand !== null && text
      ? format("chip-text", { value: operand })
      : operand,
  );
  return {
    opCode: chip.op,
    op: field ? formatOpLabel(format, field, chip.op) : chip.op,
    first,
    second,
  };
}

function resolveRangeEnds(min: string | null, max: string | null): string {
  if (min === null) {
    return "max";
  }
  return max === null ? "min" : "both";
}

function formatFieldChip(
  format: Format,
  def: BaseGridDef,
  chip: FieldChip,
  label: string,
): string {
  const { opCode, op, first, second } = readChipOperands(format, def, chip);
  switch (getFilterValueType(chip.op)) {
    case "list":
      return format("chip-list", { label, op, opCode });
    case "blank":
      return format("chip-none", { label, op, opCode });
    case "between":
      return format("chip-pair", {
        label,
        op,
        opCode,
        min: first ?? format("chip-open-end"),
        max: second ?? format("chip-open-end"),
      });
    case "period":
      return format("chip-one", {
        label,
        op,
        opCode,
        value: chip.period ? formatPeriod(format, chip.period) : "",
      });
    case "value":
      return format("chip-one", { label, op, opCode, value: first ?? "" });
  }
}

function formatArrow(direction: SortDirection): string {
  return direction === "asc" ? "↑" : "↓";
}

export function formatChip(
  format: Format,
  def: BaseGridDef,
  chip: FilterChip,
): ChipItem {
  const label =
    "field" in chip
      ? formatSortLabel(format, def, chip.field)
      : format("search-filter");
  const removable = chip.clear !== null;
  switch (chip.type) {
    case "filter": {
      const boolean = getField(def, chip.field)?.type === "boolean";
      const listed = getFilterValueType(chip.op) === "list";
      return {
        id: chip.id,
        type: chip.type,
        label: formatFieldChip(format, def, chip, label),
        values: listed
          ? chip.values.map((value) => ({
              id: value.value ?? "",
              label: formatChipValue(format, value, boolean),
            }))
          : undefined,
        removable,
      };
    }
    case "combine":
      return {
        id: chip.id,
        type: chip.type,
        label: format("chip-match-any"),
        removable,
      };
    case "group":
      return {
        id: chip.id,
        type: chip.type,
        label:
          chip.id === "group"
            ? format("chip-group", { label })
            : format("chip-then-group", { label }),
        removable,
      };
    case "search":
      return {
        id: chip.id,
        type: chip.type,
        label: format("chip-search", { value: chip.value }),
        removable,
      };
    case "sort":
      return {
        id: chip.id,
        type: chip.type,
        label: chip.sort
          .map((sort, at) =>
            format(at === 0 ? "chip-sort" : "chip-sort-then", {
              label: formatSortLabel(format, def, sort.field),
              direction: formatArrow(sort.direction),
            }),
          )
          .join(""),
        removable,
      };
  }
}

const PILL_MAX_VALUES = 2;

function formatPillValues(
  format: Format,
  def: BaseGridDef,
  chip: FieldChip,
): string {
  const boolean = getField(def, chip.field)?.type === "boolean";
  const labels = chip.values.map((value) =>
    formatChipValue(format, value, boolean),
  );
  return format("pill-values", {
    values: labels.slice(0, PILL_MAX_VALUES).join(", "),
    more: Math.max(0, labels.length - PILL_MAX_VALUES),
  });
}

function formatPillValue(
  format: Format,
  def: BaseGridDef,
  chip: FieldChip,
): string {
  const {
    opCode,
    op,
    first: min,
    second: max,
  } = readChipOperands(format, def, chip);
  switch (getFilterValueType(chip.op)) {
    case "list":
      return format("pill-list", {
        opCode,
        op,
        values: formatPillValues(format, def, chip),
      });
    case "blank":
      return op;
    case "between":
      return format("pill-pair", {
        opCode,
        op,
        min: min ?? format("chip-open-end"),
        max: max ?? format("chip-open-end"),
        range: format("pill-range", {
          min: min ?? "",
          max: max ?? "",
          ends: resolveRangeEnds(min, max),
        }),
      });
    case "period":
      return chip.period ? formatPeriod(format, chip.period) : op;
    case "value":
      return format("pill-one", { opCode, op, value: min ?? "" });
  }
}

export function formatPill(
  format: Format,
  def: BaseGridDef,
  chips: FieldChip[],
  label: string,
): string {
  const value = chips
    .map((chip) => formatPillValue(format, def, chip))
    .reduce((first, rest) => format("pill-joined", { first, rest }));
  return format("pill", { label, value });
}

export function formatSortDirection(
  format: Format,
  field: BaseFieldDef,
  direction: SortDirection,
): string {
  return format(`sort-directions.${resolveSortType(field)}.${direction}`);
}

export function formatSortEntry(
  format: Format,
  def: BaseGridDef,
  sort: Sort,
): string {
  const field = getField(def, sort.field);
  const label = formatSortLabel(format, def, sort.field);
  const sortType = field ? resolveSortType(field) : "other";
  const direction = format(
    `sort-entry-directions.${sortType}.${sort.direction}`,
  );
  return format("sort-entry", { label, direction });
}

// A refusal names its field by key, the one thing a server knows; the user reads the field's label.
export function nameProblem(
  format: Format,
  def: BaseGridDef,
  problem: Problem,
): Problem {
  const { field: key, op } = problem.params;
  if (typeof key !== "string") {
    return problem;
  }
  const field = getField(def, key);
  if (!field && !isManualOrderField(def, key)) {
    return problem;
  }
  const opLabel =
    field && typeof op === "string" && isFilterOp(op)
      ? formatOpLabel(format, field, op)
      : op;
  return {
    ...problem,
    params: {
      ...problem.params,
      label: formatSortLabel(format, def, key),
      ...(opLabel === undefined ? {} : { opLabel }),
    },
  };
}
