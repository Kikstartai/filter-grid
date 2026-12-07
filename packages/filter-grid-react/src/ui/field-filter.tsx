"use client";

import { useAsyncOptions } from "@ui-sdk/react/async-options";
import {
  Combobox,
  ComboboxChip,
  ComboboxChipRemove,
  ComboboxChips,
  ComboboxClear,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxList,
  ComboboxStatus,
  ComboboxValue,
} from "@ui-sdk/react/combobox";
import {
  CalendarDay,
  CalendarGrid,
  CalendarHeading,
  CalendarNext,
  CalendarPrevious,
  CalendarWeekday,
  CalendarWeekdays,
  CalendarWeeks,
  DatePicker,
  DatePickerContent,
  DatePickerInput,
  DatePickerTrigger,
} from "@ui-sdk/react/date-picker";
import { Input, InputClear, InputGroup } from "@ui-sdk/react/input";
import {
  NumberInput,
  NumberInputControl,
  NumberInputGroup,
} from "@ui-sdk/react/number-input";
import {
  Select,
  SelectClear,
  SelectContent,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { useState, type FormEvent } from "react";

import {
  convertFilter,
  DATE_PRESETS,
  getField,
  getFieldFilter,
  listAllowedOps,
  listGridFilters,
  hasFixedValues,
  labelKey,
  listFilterOps,
  resolveFilterField,
  toDefFilter,
  type GridFeatures,
  type GridFilter,
  foldCase,
  fromDayBound,
  fromNumberBound,
  getFilterValueType,
  isDatePreset,
  isDateType,
  numberEntryOptions,
  resolveCurrency,
  resolveFilterType,
  TEXT_MAX_LENGTH,
  toNumberBound,
  type BaseFieldDef,
  type FilterType,
  type FieldOption,
  type FilterControl,
  type Filter,
  type FilterOp,
} from "@kikstart/filter-grid";

import {
  useFilterGridActions,
  useFilterGridMeta,
} from "../provider/filter-grid-context.tsx";
import { formatReason } from "../provider/filter-grid-format.ts";
import {
  useAvailability,
  useEditLock,
  useFormatGridProblem,
  useLabelState,
  useQueryState,
} from "../provider/filter-grid-hooks.ts";
import { FieldFrame } from "./field-frame.tsx";
import type { ControlState } from "./fields.ts";
import { ChevronLeftIcon, ChevronRightIcon, XIcon } from "./icons.tsx";
import {
  formatOpLabel,
  useCurrency,
  useLocale,
  useFormat,
  type Format,
} from "./messages.tsx";
import { SelectOption } from "./select-option.tsx";

type LoadOptions = (
  text: string,
  signal: AbortSignal,
) => Promise<FieldOption[]>;

interface FilterOpOption {
  op: FilterOp;
  disabled?: boolean;
  reason?: string | null;
}

interface ListProps extends ControlState {
  field: BaseFieldDef;
  values: (string | null)[];
  onValuesChange: (values: (string | null)[]) => void;
  multiple?: boolean;
  blank?: boolean;
}

type EqualsSelectProps = ListProps;

interface LookupFilterProps extends ListProps {
  loadOptions: LoadOptions;
  valueLabels?: Record<string, string>;
  onOptionPick?: (option: FieldOption) => void;
}

export interface FieldFilterProps {
  field: BaseFieldDef;
  def?: GridFilter;
}

interface FilterFrameProps extends ControlState {
  field: BaseFieldDef;
  control?: FilterControl;
  ops: FilterOpOption[];
  filter: Filter | null;
  onFilterChange: (filter: Filter | null) => void;
  loadOptions?: LoadOptions;
  valueLabels?: Record<string, string>;
  onOptionPick?: (option: FieldOption) => void;
}

const MAX_LABELS = 2;
const BLANK_CHOICE = "\u0000blank";
const PREFERRED_OPS: Record<FilterType, FilterOp> = {
  text: "contains",
  number: "between",
  date: "in_period",
  choice: "in",
  array: "in",
};

function toChoices(values: (string | null)[]): string[] {
  return values.map((value) => value ?? BLANK_CHOICE);
}

function fromChoices(choices: string[]): (string | null)[] {
  return choices.map((choice) => (choice === BLANK_CHOICE ? null : choice));
}

function toList(value: string | string[] | null): string[] {
  if (value === null) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
}

function listItems(
  field: BaseFieldDef,
  blank: boolean,
  label: string,
): FieldOption[] {
  const options = field.options ?? [];
  return blank ? [{ value: BLANK_CHOICE, label }, ...options] : options;
}

interface ChoicePartsProps {
  field: BaseFieldDef;
  items: FieldOption[];
  multiple?: boolean;
}

function ChoiceParts({ field, items, multiple }: ChoicePartsProps) {
  const format = useFormat();
  const label = { label: field.label };
  return (
    <>
      <SelectTrigger
        aria-label={format("field-filter", label)}
        data-filter={field.key}
        data-multiple={multiple ? "" : undefined}
      >
        <SelectValue
          maxLabels={MAX_LABELS}
          getMoreLabel={(count) => format("more-values", { count })}
        />
      </SelectTrigger>
      <SelectClear
        className="qg-clear"
        aria-label={format("clear-field", label)}
        data-filter-clear={field.key}
      >
        <XIcon size={12} />
      </SelectClear>
      <SelectContent>
        {items.map((option) => (
          <SelectOption
            key={option.value}
            value={option.value}
            label={option.label}
          />
        ))}
      </SelectContent>
    </>
  );
}

function EqualsSelect({
  field,
  values,
  onValuesChange,
  multiple,
  blank = false,
  disabled,
}: EqualsSelectProps) {
  const format = useFormat();
  const items = listItems(field, blank, format("blank-value"));
  const choices = toChoices(values);
  if (multiple) {
    return (
      <Select
        multiple
        items={items}
        value={choices}
        disabled={disabled}
        placeholder={format("any")}
        onValueChange={(next: string[]) => onValuesChange(fromChoices(next))}
      >
        <ChoiceParts field={field} items={items} multiple />
      </Select>
    );
  }
  return (
    <Select
      items={items}
      value={choices[0] ?? null}
      disabled={disabled}
      placeholder={format("any")}
      onValueChange={(next: string | null) =>
        onValuesChange(fromChoices(toList(next)))
      }
    >
      <ChoiceParts field={field} items={items} />
    </Select>
  );
}

function useLookup({
  values,
  valueLabels = {},
  blank = false,
  loadOptions,
  onOptionPick,
  onValuesChange,
}: LookupFilterProps) {
  const format = useFormat();
  const [text, setText] = useState("");
  const [opened, setOpened] = useState(false);
  const options = useAsyncOptions<FieldOption>(
    (query, { signal }) => loadOptions(query, signal),
    { debounce: 250 },
  );
  const reserved = blank
    ? [{ value: BLANK_CHOICE, label: format("blank-value") }]
    : [];
  const choose = (value: string | string[] | null) => {
    const next = toList(value);
    for (const option of options.items) {
      if (next.includes(option.value)) {
        onOptionPick?.(option);
      }
    }
    onValuesChange(fromChoices(next));
  };
  return {
    status: options.status,
    choices: toChoices(values),
    items: text.trim() === "" ? [...reserved, ...options.items] : options.items,
    labels: {
      ...valueLabels,
      [BLANK_CHOICE]: format("blank-value"),
    } as Record<string, string>,
    setQuery: (query: string) => {
      setText(query);
      options.setQuery(query);
    },
    // A lookup asks for its options when first opened, so a page of lookup filters sends no option request until one opens.
    open: (open: boolean) => {
      if (open && !opened) {
        setOpened(true);
        options.reload();
      }
    },
    choose,
  };
}

function LookupItems({ items }: { items: FieldOption[] }) {
  const format = useFormat();
  return (
    <ComboboxContent>
      <ComboboxStatus />
      <ComboboxEmpty>{format("no-match")}</ComboboxEmpty>
      <ComboboxList>
        {items.map((option) => (
          <ComboboxItem
            key={option.value}
            value={option.value}
            label={option.label}
          >
            {option.label}
            <ComboboxItemIndicator />
          </ComboboxItem>
        ))}
      </ComboboxList>
    </ComboboxContent>
  );
}

function LookupSingle(props: LookupFilterProps) {
  const { field, disabled } = props;
  const format = useFormat();
  const lookup = useLookup(props);
  const current = lookup.choices[0] ?? null;
  const label = { label: field.label };
  return (
    <Combobox<string>
      key={current ? (lookup.labels[current] ?? "") : ""}
      items={lookup.items}
      filter={false}
      status={lookup.status}
      value={current}
      disabled={disabled}
      itemToLabel={(value) => lookup.labels[value] ?? value}
      onQueryChange={lookup.setQuery}
      onOpenChange={lookup.open}
      onValueChange={lookup.choose}
    >
      <ComboboxInput
        className="qg-combobox-input"
        aria-label={format("field-filter", label)}
        placeholder={format("search-field", label)}
        data-filter={field.key}
      />
      <ComboboxClear
        className="qg-clear"
        aria-label={format("clear-field", label)}
        data-filter-clear={field.key}
      >
        <XIcon size={12} />
      </ComboboxClear>
      <LookupItems items={lookup.items} />
    </Combobox>
  );
}

interface LookupChipState {
  value: unknown;
}

function LookupMultiple(props: LookupFilterProps) {
  const { field, disabled } = props;
  const format = useFormat();
  const lookup = useLookup(props);
  const label = { label: field.label };
  return (
    <Combobox<string>
      multiple
      items={lookup.items}
      filter={false}
      status={lookup.status}
      value={lookup.choices}
      disabled={disabled}
      itemToLabel={(value) => lookup.labels[value] ?? value}
      onQueryChange={lookup.setQuery}
      onOpenChange={lookup.open}
      onValueChange={lookup.choose}
    >
      <ComboboxChips className="qg-combobox-chips">
        <ComboboxValue>
          {(state: LookupChipState) =>
            toList(state.value as string[]).map((value) => (
              <ComboboxChip
                key={value}
                value={value}
                className="qg-combobox-chip"
              >
                <bdi>{lookup.labels[value] ?? value}</bdi>
                <ComboboxChipRemove
                  className="qg-chip-remove"
                  aria-label={format("remove-chip", {
                    label: lookup.labels[value] ?? value,
                  })}
                >
                  <XIcon size={12} />
                </ComboboxChipRemove>
              </ComboboxChip>
            ))
          }
        </ComboboxValue>
        <ComboboxInput
          className="qg-combobox-input"
          aria-label={format("field-filter", label)}
          placeholder={format("search-field", label)}
          data-filter={field.key}
          data-multiple=""
        />
      </ComboboxChips>
      <LookupItems items={lookup.items} />
    </Combobox>
  );
}

function LookupFilter(props: LookupFilterProps) {
  if (props.multiple) {
    return <LookupMultiple {...props} />;
  }
  return <LookupSingle {...props} />;
}

function CalendarParts() {
  return (
    <DatePickerContent>
      <CalendarPrevious>
        <ChevronLeftIcon />
      </CalendarPrevious>
      <CalendarHeading />
      <CalendarNext>
        <ChevronRightIcon />
      </CalendarNext>
      <CalendarGrid>
        <CalendarWeekdays>
          {(index) => <CalendarWeekday index={index} />}
        </CalendarWeekdays>
        <CalendarWeeks>
          {(cell) => <CalendarDay value={cell.date} />}
        </CalendarWeeks>
      </CalendarGrid>
    </DatePickerContent>
  );
}

interface EditorProps extends ControlState {
  field: BaseFieldDef;
  op: FilterOp;
  filter: Filter | null;
  onFilterChange: (filter: Filter | null) => void;
}

function readOne(filter: Filter | null): string | null {
  return filter && "value" in filter ? filter.value : null;
}

function readPair(filter: Filter | null): [string | null, string | null] {
  return filter && "min" in filter ? [filter.min, filter.max] : [null, null];
}

function DateOne({ field, op, filter, disabled, onFilterChange }: EditorProps) {
  const format = useFormat();
  const label = { label: field.label };
  const value = readOne(filter);
  const change = (next: unknown) =>
    onFilterChange(
      typeof next === "string" && next
        ? ({ field: field.key, op, value: next } as Filter)
        : null,
    );
  return (
    <DatePicker
      value={value === null ? null : fromDayBound(value)}
      disabled={disabled}
      onValueChange={change}
    >
      <div className="qg-range">
        <DatePickerInput
          aria-label={format("range-value", label)}
          data-filter={`${field.key}.value`}
        />
        <DatePickerTrigger
          aria-label={format("pick-date", label)}
          data-filter={`${field.key}.calendar`}
        />
      </div>
      <CalendarParts />
    </DatePicker>
  );
}

function DatePair({
  field,
  op,
  filter,
  disabled,
  onFilterChange,
}: EditorProps) {
  const format = useFormat();
  const label = { label: field.label };
  const [min, max] = readPair(filter);
  const change = (next: unknown) =>
    onFilterChange(
      Array.isArray(next) && next.length === 2
        ? ({
            field: field.key,
            op,
            min: String(next[0]),
            max: String(next[1]),
          } as Filter)
        : null,
    );
  return (
    <DatePicker
      mode="range"
      value={min && max ? [fromDayBound(min), fromDayBound(max)] : null}
      disabled={disabled}
      onValueChange={change}
    >
      <div className="qg-range">
        <DatePickerInput
          aria-label={format("range-from", label)}
          placeholder={format("from")}
          data-filter={`${field.key}.min`}
        />
        <span className="qg-range-dash">–</span>
        <DatePickerInput
          end
          placeholder={format("to")}
          aria-label={format("range-to", label)}
          data-filter={`${field.key}.max`}
        />
        <DatePickerTrigger
          aria-label={format("pick-dates", label)}
          data-filter={`${field.key}.calendar`}
        />
      </div>
      <CalendarParts />
    </DatePicker>
  );
}

interface NumberBoundProps {
  field: BaseFieldDef;
  part: "min" | "max" | "value";
  value: number | null;
  disabled?: boolean;
  onValueChange: (value: number | null) => void;
  onValueCommit: (value: number | null) => void;
}

function NumberBound({
  field,
  part,
  value,
  disabled,
  onValueChange,
  onValueCommit,
}: NumberBoundProps) {
  const format = useFormat();
  const locale = useLocale();
  const currency = useCurrency();
  const label = { label: field.label };
  const names = {
    min: format("range-from", label),
    max: format("range-to", label),
    value: format("range-value", label),
  };
  const entry = numberEntryOptions(field, resolveCurrency(field, currency));
  return (
    <NumberInput
      value={value}
      min={0}
      step={entry.step}
      format={entry.format}
      locale={locale}
      disabled={disabled}
      onValueChange={onValueChange}
      onValueCommit={onValueCommit}
    >
      <NumberInputGroup>
        <NumberInputControl
          className="qg-number-input"
          aria-label={names[part]}
          placeholder={format(part)}
          data-filter={`${field.key}.${part}`}
        />
      </NumberInputGroup>
    </NumberInput>
  );
}

function useNumberDraft(field: BaseFieldDef, filter: Filter | null) {
  const [first, second] =
    filter && "min" in filter ? readPair(filter) : [readOne(filter), null];
  const key = `${first ?? ""}|${second ?? ""}`;
  const [seen, setSeen] = useState(key);
  const [low, setLow] = useState(fromNumberBound(field, first));
  const [high, setHigh] = useState(fromNumberBound(field, second));
  if (seen !== key) {
    setSeen(key);
    setLow(fromNumberBound(field, first));
    setHigh(fromNumberBound(field, second));
  }
  return { low, high, setLow, setHigh };
}

function NumberOne(props: EditorProps) {
  const { field, op, filter, disabled, onFilterChange } = props;
  const draft = useNumberDraft(field, filter);
  const commit = (next: number | null) => {
    const value = toNumberBound(field, next);
    if (value !== null) {
      onFilterChange({ field: field.key, op, value } as Filter);
      return;
    }
    if (filter) {
      onFilterChange(null);
    }
  };
  return (
    <NumberBound
      field={field}
      part="value"
      value={draft.low}
      disabled={disabled}
      onValueChange={draft.setLow}
      onValueCommit={commit}
    />
  );
}

function NumberPair(props: EditorProps) {
  const { field, op, filter, disabled, onFilterChange } = props;
  const draft = useNumberDraft(field, filter);
  const commit = (low: number | null, high: number | null) => {
    const min = toNumberBound(field, low);
    const max = toNumberBound(field, high);
    if (min !== null || max !== null) {
      onFilterChange({ field: field.key, op, min, max } as Filter);
      return;
    }
    if (filter) {
      onFilterChange(null);
    }
  };
  return (
    <div className="qg-range">
      <NumberBound
        field={field}
        part="min"
        value={draft.low}
        disabled={disabled}
        onValueChange={draft.setLow}
        onValueCommit={(value) => commit(value, draft.high)}
      />
      <span className="qg-range-dash">–</span>
      <NumberBound
        field={field}
        part="max"
        value={draft.high}
        disabled={disabled}
        onValueChange={draft.setHigh}
        onValueCommit={(value) => commit(draft.low, value)}
      />
    </div>
  );
}

function TextOne(props: EditorProps) {
  const { field, op, filter, disabled, onFilterChange } = props;
  const format = useFormat();
  const value = readOne(filter) ?? "";
  const [seen, setSeen] = useState(value);
  const [draft, setDraft] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(value);
  }
  const apply = (text: string) => {
    const next = text.trim().slice(0, TEXT_MAX_LENGTH);
    if (next.length > 0) {
      onFilterChange({ field: field.key, op, value: next } as Filter);
      return;
    }
    if (filter && !next) {
      onFilterChange(null);
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    apply(draft);
  };
  return (
    <form className="qg-search" onSubmit={submit}>
      <InputGroup className="qg-search-group">
        <Input
          className="qg-search-input"
          type="search"
          aria-label={format("text-value", {
            label: field.label,
            opCode: op,
            op: formatOpLabel(format, field, op),
          })}
          placeholder={format("text-placeholder")}
          data-filter={`${field.key}.value`}
          value={draft}
          maxLength={TEXT_MAX_LENGTH}
          disabled={disabled}
          onChange={(event) => setDraft(event.target.value)}
        />
        <InputClear
          className="qg-clear"
          aria-label={format("clear-field", { label: field.label })}
          data-filter-clear={field.key}
          onClick={() => {
            setDraft("");
            apply("");
          }}
        >
          <XIcon size={12} />
        </InputClear>
      </InputGroup>
    </form>
  );
}

function PresetSelect({
  field,
  filter,
  disabled,
  onFilterChange,
}: EditorProps) {
  const format = useFormat();
  const label = { label: field.label };
  const items = DATE_PRESETS.map((preset) => ({
    value: preset as string,
    label: format(`date-presets.${preset}`),
  }));
  const current = filter && "preset" in filter ? filter.preset : null;
  return (
    <Select
      items={items}
      value={current}
      disabled={disabled}
      placeholder={format("any")}
      onValueChange={(next: string | null) =>
        onFilterChange(
          next !== null && isDatePreset(next)
            ? { field: field.key, op: "in_period", preset: next }
            : null,
        )
      }
    >
      <SelectTrigger
        aria-label={format("preset-field", label)}
        data-filter={`${field.key}.preset`}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectClear
        className="qg-clear"
        aria-label={format("clear-field", label)}
        data-filter-clear={field.key}
      >
        <XIcon size={12} />
      </SelectClear>
      <SelectContent>
        {items.map((option) => (
          <SelectOption
            key={option.value}
            value={option.value}
            label={option.label}
          />
        ))}
      </SelectContent>
    </Select>
  );
}

interface ListEditorProps extends EditorProps {
  control?: FilterControl;
  loadOptions?: LoadOptions;
  valueLabels?: Record<string, string>;
  onOptionPick?: (option: FieldOption) => void;
}

function ListEditor(props: ListEditorProps) {
  const { field, op, filter, onFilterChange } = props;
  const values = filter && "values" in filter ? filter.values : [];
  const list = {
    field,
    values,
    disabled: props.disabled,
    multiple: true,
    blank:
      values.includes(null) ||
      (op === "in" && field.nullable === true && field.type !== "array"),
    onValuesChange: (next: (string | null)[]) =>
      onFilterChange(
        next.length > 0
          ? ({ field: field.key, op, values: next } as Filter)
          : null,
      ),
  };
  const { loadOptions } = props;
  const searched =
    loadOptions !== undefined &&
    (props.control === "combobox" || !field.options);
  if (!searched) {
    return <EqualsSelect {...list} />;
  }
  return (
    <LookupFilter
      {...list}
      loadOptions={loadOptions}
      valueLabels={props.valueLabels}
      onOptionPick={props.onOptionPick}
    />
  );
}

function PairEditor(props: EditorProps) {
  if (isDateType(props.field.type)) {
    return <DatePair {...props} />;
  }
  return <NumberPair {...props} />;
}

function OneEditor(props: EditorProps) {
  if (resolveFilterType(props.field) === "text") {
    return <TextOne {...props} />;
  }
  if (isDateType(props.field.type)) {
    return <DateOne {...props} />;
  }
  return <NumberOne {...props} />;
}

function ValueEditor(props: ListEditorProps) {
  switch (getFilterValueType(props.op)) {
    case "blank":
      return null;
    case "list":
      return <ListEditor {...props} />;
    case "period":
      return <PresetSelect {...props} />;
    case "between":
      return <PairEditor {...props} />;
    case "value":
      return <OneEditor {...props} />;
  }
}

interface OpSelectProps extends ControlState {
  field: BaseFieldDef;
  ops: FilterOpOption[];
  op: FilterOp;
  onOpChange: (op: FilterOp) => void;
}

function OpSelect({ field, ops, op, disabled, onOpChange }: OpSelectProps) {
  const format = useFormat();
  if (ops.length < 2) {
    return null;
  }
  const items = ops.map((item) => ({
    value: item.op as string,
    label: formatOpLabel(format, field, item.op),
  }));
  return (
    <Select
      items={items}
      value={op}
      disabled={disabled}
      onValueChange={(next: string | null) => {
        const chosen = ops.find((item) => item.op === next);
        if (chosen && !chosen.disabled) {
          onOpChange(chosen.op);
        }
      }}
    >
      <SelectTrigger
        className="qg-op"
        aria-label={format("op-field", { label: field.label })}
        data-filter={`${field.key}.op`}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {ops.map((item) => (
          <SelectOption
            key={item.op}
            value={item.op}
            label={formatOpLabel(format, field, item.op)}
            disabled={item.disabled}
            reason={item.disabled ? item.reason : null}
          />
        ))}
      </SelectContent>
    </Select>
  );
}

function resolveDefaultOp(
  field: BaseFieldDef,
  ops: FilterOpOption[],
): FilterOp {
  const open = ops.filter((item) => !item.disabled);
  const preferred = PREFERRED_OPS[resolveFilterType(field)];
  const pick =
    open.find((item) => item.op === preferred) ??
    open[0] ??
    ops.find((item) => item.op === preferred) ??
    ops[0];
  return pick?.op ?? preferred;
}

function FilterFrame(props: FilterFrameProps) {
  const { field, ops, filter, disabled, reason, onFilterChange } = props;
  const [picked, setPicked] = useState<FilterOp | null>(null);
  const op = filter?.op ?? picked ?? resolveDefaultOp(field, ops);
  const listed = ops.some((item) => item.op === op)
    ? ops
    : [...ops, { op, disabled: true }];
  const current = listed.find((item) => item.op === op);
  const chooseOp = (next: FilterOp) => {
    setPicked(next);
    if (getFilterValueType(next) === "blank") {
      onFilterChange({ field: field.key, op: next } as Filter);
      return;
    }
    if (filter) {
      onFilterChange(convertFilter(filter, next));
    }
  };
  return (
    <FieldFrame
      name={field.key}
      type={resolveFilterType(field)}
      label={field.label}
      disabled={disabled}
      reason={reason}
    >
      <OpSelect
        field={field}
        ops={listed}
        op={op}
        disabled={disabled}
        onOpChange={chooseOp}
      />
      <ValueEditor
        field={field}
        op={op}
        filter={filter}
        disabled={disabled || (current?.disabled === true && filter === null)}
        control={props.control}
        loadOptions={props.loadOptions}
        valueLabels={props.valueLabels}
        onOptionPick={props.onOptionPick}
        onFilterChange={onFilterChange}
      />
    </FieldFrame>
  );
}

export function useFilterOps(
  key: string,
  filterDef?: GridFilter,
): FilterOpOption[] {
  const formatGridProblem = useFormatGridProblem();
  const availability = useAvailability();
  const entries = availability.filters[key] ?? [];
  const kept = filterDef
    ? listFilterOps(
        entries.map((entry) => entry.op),
        filterDef,
      )
    : entries.map((entry) => entry.op);
  return entries
    .filter((entry) => kept.includes(entry.op))
    .map((entry) => ({
      op: entry.op,
      disabled: !entry.available,
      reason: entry.reason
        ? formatReason(formatGridProblem, entry.reason)
        : null,
    }));
}

export function toInitialFilter(
  filterDef: GridFilter,
  op: FilterOp,
): Filter | null {
  const values = filterDef.initialValues;
  if (values.length === 0) {
    return null;
  }
  return toDefFilter(filterDef.field, op, values);
}

function useFieldFilter(key: string, filterDef?: GridFilter) {
  const { dispatch } = useFilterGridActions();
  const query = useQueryState();
  const ops = useFilterOps(key, filterDef);
  const locked = useEditLock();
  const filter = getFieldFilter(query, key);
  const unavailable = filter === null && ops.every((item) => item.disabled);
  return {
    ops,
    filter,
    disabled: locked !== null || unavailable,
    reason: locked ?? (unavailable ? (ops[0]?.reason ?? null) : null),
    onFilterChange: (next: Filter | null) =>
      dispatch(
        next
          ? { type: "setFilter", filter: next, at: 0 }
          : { type: "removeFilter", field: key, at: 0 },
      ),
  };
}

function withBooleanOptions(field: BaseFieldDef, format: Format): BaseFieldDef {
  if (field.type !== "boolean" || field.options) {
    return field;
  }
  return {
    ...field,
    options: [
      { value: "true", label: format("boolean-true") },
      { value: "false", label: format("boolean-false") },
    ],
  };
}

function isListField(field: BaseFieldDef): boolean {
  const filterType = resolveFilterType(field);
  return filterType === "choice" || filterType === "array";
}

// A combobox searches; a select lists. The def's control picks between them where the field could take either.
function isLookupField(field: BaseFieldDef, control?: FilterControl): boolean {
  if (!isListField(field)) {
    return false;
  }
  if (control === "combobox") {
    return true;
  }
  return !hasFixedValues(field) && control !== "select";
}

// A search box with nothing to search has no place: without an options function a field with no values of its own is no filter, in the bar, Add filter or a header.
export function isFilterOffered(
  field: BaseFieldDef,
  features: GridFeatures,
  filterDef?: GridFilter,
): boolean {
  const own = filterDef ? resolveFilterField(field, filterDef) : field;
  return (
    !isLookupField(own, filterDef?.control) ||
    features.options ||
    hasFixedValues(own)
  );
}

export function useOfferedFilters(): Record<string, GridFilter> {
  const { def, source } = useFilterGridMeta();
  return Object.fromEntries(
    listGridFilters(def).flatMap((filter) => {
      const field = getField(def, filter.field);
      const offered =
        field !== null &&
        isFilterOffered(field, source.features, filter) &&
        listFilterOps(listAllowedOps(source.capabilities, field.key), filter)
          .length > 0;
      return offered ? [[filter.field, filter]] : [];
    }),
  );
}

function searchOptions(options: FieldOption[], text: string): FieldOption[] {
  const needle = foldCase(text.trim());
  return options.filter((option) => foldCase(option.label).includes(needle));
}

function ChoiceFieldFilter({ field, def: filterDef }: FieldFilterProps) {
  const format = useFormat();
  return (
    <FilterFrame
      field={withBooleanOptions(field, format)}
      {...useFieldFilter(field.key, filterDef)}
    />
  );
}

function LookupFieldFilter({ field, def: filterDef }: FieldFilterProps) {
  const { loadOptions, rememberLabel } = useFilterGridActions();
  const format = useFormat();
  const known = useLabelState();
  const bound = useFieldFilter(field.key, filterDef);
  const local = withBooleanOptions(field, format).options;
  const values =
    bound.filter && "values" in bound.filter ? bound.filter.values : [];
  return (
    <FilterFrame
      field={field}
      control={filterDef?.control}
      {...bound}
      loadOptions={(text, signal) =>
        local
          ? Promise.resolve(searchOptions(local, text))
          : loadOptions(field.key, text, signal)
      }
      valueLabels={Object.fromEntries(
        values.flatMap((value) => {
          const label =
            value === null
              ? null
              : (local?.find((option) => option.value === value)?.label ??
                known[labelKey(field.key, value)]);
          return value !== null && label ? [[value, label]] : [];
        }),
      )}
      onOptionPick={(option: FieldOption) =>
        rememberLabel(field.key, option.value, option.label)
      }
    />
  );
}

export function FieldFilter(props: FieldFilterProps) {
  const { source } = useFilterGridMeta();
  const field = props.def
    ? resolveFilterField(props.field, props.def)
    : props.field;
  if (!isFilterOffered(props.field, source.features, props.def)) {
    return null;
  }
  if (isLookupField(field, props.def?.control)) {
    return <LookupFieldFilter field={field} def={props.def} />;
  }
  return <ChoiceFieldFilter field={field} def={props.def} />;
}
