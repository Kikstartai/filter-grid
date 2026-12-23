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
import { Input, InputGroup } from "@ui-sdk/react/input";
import {
  NumberInput,
  NumberInputControl,
  NumberInputGroup,
} from "@ui-sdk/react/number-input";
import { useRef, useState, type FormEvent } from "react";

import {
  fromDayBound,
  fromNumberBound,
  normalizeTextInput,
  numberEntryOptions,
  resolveCurrency,
  TEXT_MAX_LENGTH,
  toNumberBound,
  type BaseFieldDef,
  type FieldOption,
  type Filter,
  type FilterOp,
} from "@kikstart/filter-grid";
import { formatOpLabel } from "@kikstart/filter-grid/messages";

import type { ControlState } from "./fields.ts";
import { ChevronLeftIcon, ChevronRightIcon, XIcon } from "./icons.tsx";
import { useCurrency, useFormat, useLocale } from "./messages.tsx";
import { useCommitTimer } from "./use-commit-timer.ts";
import { useMounted } from "./use-mounted.ts";

export type LoadOptions = (
  text: string,
  signal: AbortSignal,
) => Promise<FieldOption[]>;

export const BLANK_CHOICE = "\u0000blank";

export function toChoices(values: (string | null)[]): string[] {
  return values.map((value) => value ?? BLANK_CHOICE);
}

export function fromChoices(choices: string[]): (string | null)[] {
  return choices.map((choice) => (choice === BLANK_CHOICE ? null : choice));
}

function toList(value: string | string[] | null): string[] {
  if (value === null) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
}

export interface ListProps extends ControlState {
  field: BaseFieldDef;
  values: (string | null)[];
  onValuesChange: (values: (string | null)[]) => void;
  multiple?: boolean;
  blank?: boolean;
}

export interface LookupFilterProps extends ListProps {
  loadOptions: LoadOptions;
  valueLabels?: Record<string, string>;
  onOptionPick?: (option: FieldOption) => void;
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
            data-option={option.value}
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
        className="fg-combobox-input"
        aria-label={format("field-filter", label)}
        placeholder={format("search-field", label)}
        data-filter={field.key}
      />
      <ComboboxClear
        className="fg-clear"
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
      <ComboboxChips className="fg-combobox-chips">
        <ComboboxValue>
          {(state: LookupChipState) =>
            toList(state.value as string[]).map((value) => (
              <ComboboxChip
                key={value}
                value={value}
                className="fg-combobox-chip"
              >
                <bdi>{lookup.labels[value] ?? value}</bdi>
                <ComboboxChipRemove
                  className="fg-chip-remove"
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
          className="fg-combobox-input"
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

export function LookupFilter(props: LookupFilterProps) {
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

export interface EditorProps extends ControlState {
  field: BaseFieldDef;
  op: FilterOp;
  filter: Filter | null;
  onFilterChange: (filter: Filter | null) => void;
}

export function readOne(filter: Filter | null): string | null {
  return filter && "value" in filter ? filter.value : null;
}

export function readPair(
  filter: Filter | null,
): [string | null, string | null] {
  return filter && "min" in filter ? [filter.min, filter.max] : [null, null];
}

// An empty date picker reads today's date when it is made, which a static prerender refuses, so it renders once mounted.
export function DateOne(props: EditorProps) {
  const mounted = useMounted();
  if (!mounted && readOne(props.filter) === null) {
    return null;
  }
  return <DateOnePicker {...props} />;
}

export function DatePair(props: EditorProps) {
  const mounted = useMounted();
  const [min, max] = readPair(props.filter);
  if (!mounted && (min === null || max === null)) {
    return null;
  }
  return <DatePairPicker {...props} />;
}

function DateOnePicker({
  field,
  op,
  filter,
  disabled,
  onFilterChange,
}: EditorProps) {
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
      <div className="fg-range">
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

function DatePairPicker({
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
      <div className="fg-range">
        <DatePickerInput
          aria-label={format("range-from", label)}
          placeholder={format("from")}
          data-filter={`${field.key}.min`}
        />
        <span className="fg-range-dash">–</span>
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
          className="fg-number-input"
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
  return { key, low, high, setLow, setHigh };
}

export function NumberOne(props: EditorProps) {
  const { field, op, filter, disabled, onFilterChange } = props;
  const draft = useNumberDraft(field, filter);
  const timer = useCommitTimer(`${draft.key}|${op}`);
  const commit = (next: number | null) => {
    const value = toNumberBound(field, next);
    if (value !== null) {
      if (value !== readOne(filter) || filter?.op !== op) {
        onFilterChange({ field: field.key, op, value } as Filter);
      }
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
      onValueChange={(next) => {
        draft.setLow(next);
        timer.schedule(() => commit(next));
      }}
      onValueCommit={(next) => {
        timer.flush(() => commit(next));
      }}
    />
  );
}

export function NumberPair(props: EditorProps) {
  const { field, op, filter, disabled, onFilterChange } = props;
  const draft = useNumberDraft(field, filter);
  const timer = useCommitTimer(`${draft.key}|${op}`);
  const commit = (low: number | null, high: number | null) => {
    const min = toNumberBound(field, low);
    const max = toNumberBound(field, high);
    if (min !== null || max !== null) {
      if (`${min ?? ""}|${max ?? ""}` !== draft.key || filter?.op !== op) {
        onFilterChange({ field: field.key, op, min, max } as Filter);
      }
      return;
    }
    if (filter) {
      onFilterChange(null);
    }
  };
  return (
    <div className="fg-range">
      <NumberBound
        field={field}
        part="min"
        value={draft.low}
        disabled={disabled}
        onValueChange={(next) => {
          draft.setLow(next);
          timer.schedule(() => commit(next, draft.high));
        }}
        onValueCommit={(next) => {
          timer.flush(() => commit(next, draft.high));
        }}
      />
      <span className="fg-range-dash">–</span>
      <NumberBound
        field={field}
        part="max"
        value={draft.high}
        disabled={disabled}
        onValueChange={(next) => {
          draft.setHigh(next);
          timer.schedule(() => commit(draft.low, next));
        }}
        onValueCommit={(next) => {
          timer.flush(() => commit(draft.low, next));
        }}
      />
    </div>
  );
}

export function TextOne(props: EditorProps) {
  const { field, op, filter, disabled, onFilterChange } = props;
  const format = useFormat();
  const value = readOne(filter) ?? "";
  const [seen, setSeen] = useState(value);
  const [draft, setDraft] = useState(value);
  const input = useRef<HTMLInputElement>(null);
  const timer = useCommitTimer(`${value}|${op}`);
  if (seen !== value) {
    setSeen(value);
    if (value !== (normalizeTextInput(draft) ?? "")) {
      setDraft(value);
    }
  }
  const apply = (text: string) => {
    const next = normalizeTextInput(text);
    if (next !== null) {
      if (next !== readOne(filter) || filter?.op !== op) {
        onFilterChange({ field: field.key, op, value: next } as Filter);
      }
      return;
    }
    if (filter) {
      onFilterChange(null);
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    timer.flush(() => apply(draft));
  };
  return (
    <form className="fg-search" onSubmit={submit}>
      <InputGroup className="fg-search-group">
        <Input
          className="fg-search-input"
          ref={input}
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
          onChange={(event) => {
            const text = event.target.value;
            setDraft(text);
            timer.schedule(() => apply(text));
          }}
        />
        {/* Not InputClear: with one in the group, Escape empties the field, which removes the filter, instead of closing the filter's popover. */}
        {draft !== "" && !disabled && (
          <button
            type="button"
            className="fg-clear"
            data-slot="input-clear"
            data-filled=""
            aria-label={format("clear-field", { label: field.label })}
            data-filter-clear={field.key}
            onClick={() => {
              setDraft("");
              timer.flush(() => apply(""));
              input.current?.focus();
            }}
          >
            <XIcon size={12} />
          </button>
        )}
      </InputGroup>
    </form>
  );
}
