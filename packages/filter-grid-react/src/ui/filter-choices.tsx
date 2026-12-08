"use client";

import { Button } from "@ui-sdk/react/button";
import { Input } from "@ui-sdk/react/input";
import {
  Listbox,
  ListboxItem,
  ListboxItemIndicator,
} from "@ui-sdk/react/listbox";
import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
  SliderValue,
} from "@ui-sdk/react/slider";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { Toggle, ToggleGroup } from "@ui-sdk/react/toggle";
import { useState } from "react";

import {
  formatCount,
  fromNumberBound,
  isCountedFacetField,
  listLocalOptions,
  numberEntryOptions,
  resolveCurrency,
  toNumberBound,
  type BaseFieldDef,
  type FieldOption,
  type Filter,
  type FilterOp,
  type GridFilter,
  type Period,
} from "@kikstart/filter-grid";
import { formatPeriod } from "@kikstart/filter-grid/messages";

import {
  useFacetState,
  useFeatures,
  useRowsRefused,
} from "../provider/filter-grid-hooks.ts";
import {
  BLANK_CHOICE,
  DatePair,
  fromChoices,
  readPair,
  toChoices,
  type EditorProps,
  type ListProps,
} from "./filter-editors.tsx";
import { CheckIcon } from "./icons.tsx";
import { useCurrency, useFormat, useLocale } from "./messages.tsx";

const CHOICE_SEARCH_FROM = 10;

function listChoiceItems(
  field: BaseFieldDef,
  blank: boolean,
  label: string,
): FieldOption[] {
  const options = field.options ?? [];
  return blank ? [...options, { value: BLANK_CHOICE, label }] : options;
}

interface ChoiceCountProps {
  count: number | null;
}

function ChoiceCount({ count }: ChoiceCountProps) {
  const locale = useLocale();
  if (count === null) {
    return null;
  }
  return (
    <bdi className="qg-choice-count" data-facet-count>
      {formatCount(count, locale)}
    </bdi>
  );
}

interface ChoiceItemsProps extends ListProps {
  items: FieldOption[];
  counts: Record<string, number> | null;
}

function ChoiceItems({
  field,
  items,
  values,
  counts,
  disabled,
  onValuesChange,
}: ChoiceItemsProps) {
  const format = useFormat();
  return (
    <Listbox
      multiple
      className="qg-choice-list"
      aria-label={format("field-filter", { label: field.label })}
      value={toChoices(values)}
      disabled={disabled}
      onValueChange={(next: string[]) => onValuesChange(fromChoices(next))}
      data-filter={field.key}
    >
      {items.map((option) => (
        <ListboxItem
          key={option.value}
          value={option.value}
          label={option.label}
          className="qg-choice"
          data-option={option.value === BLANK_CHOICE ? "_empty" : option.value}
        >
          <span className="qg-choice-box" aria-hidden="true">
            <ListboxItemIndicator>
              <CheckIcon size={12} />
            </ListboxItemIndicator>
          </span>
          <bdi className="qg-choice-label">{option.label}</bdi>
          <ChoiceCount count={counts ? (counts[option.value] ?? 0) : null} />
        </ListboxItem>
      ))}
    </Listbox>
  );
}

interface ChoiceSearchProps {
  field: BaseFieldDef;
  text: string;
  onTextChange: (text: string) => void;
}

function ChoiceSearch({ field, text, onTextChange }: ChoiceSearchProps) {
  const format = useFormat();
  if ((field.options?.length ?? 0) <= CHOICE_SEARCH_FROM) {
    return null;
  }
  return (
    <Input
      className="qg-choice-search"
      type="search"
      aria-label={format("search-values", { label: field.label })}
      placeholder={format("search-field", { label: field.label })}
      data-filter={`${field.key}.search`}
      value={text}
      onChange={(event) => onTextChange(event.target.value)}
    />
  );
}

interface ChoiceListProps extends ListProps {
  counts: Record<string, number> | null;
}

function listMatched(
  { field, values }: ListProps,
  all: FieldOption[],
  text: string,
): FieldOption[] {
  const matched = new Set(
    listLocalOptions(field, text).map((option) => option.value),
  );
  const ticked = new Set(values);
  return all.filter(
    (option) =>
      matched.has(option.value) ||
      ticked.has(option.value === BLANK_CHOICE ? null : option.value),
  );
}

function ChoiceClear({ field, values, disabled, onValuesChange }: ListProps) {
  const format = useFormat();
  if (values.length === 0) {
    return null;
  }
  return (
    <Button
      className="qg-choices-clear"
      aria-label={format("clear-filter", { label: field.label })}
      disabled={disabled}
      data-filter={`${field.key}.clear`}
      onClick={() => onValuesChange([])}
    >
      <bdi>{format("choices-clear")}</bdi>
    </Button>
  );
}

function ChoiceList(props: ChoiceListProps) {
  const { field, blank = false } = props;
  const format = useFormat();
  const [text, setText] = useState("");
  const all = listChoiceItems(field, blank, format("blank-value"));
  const items = text.trim() === "" ? all : listMatched(props, all, text);
  return (
    <div className="qg-choices">
      <ChoiceSearch field={field} text={text} onTextChange={setText} />
      <ChoiceItems {...props} items={items} />
      <ChoiceClear {...props} />
    </div>
  );
}

function CountedChoiceList(props: ListProps) {
  const facets = useFacetState(props.field.key);
  const refused = useRowsRefused();
  const shown = facets.loaded && !refused;
  const counts = Object.fromEntries(
    facets.result
      .filter((item) => item.field === props.field.key)
      .map((item) => [item.value ?? BLANK_CHOICE, item.count]),
  );
  return <ChoiceList {...props} counts={shown ? counts : null} />;
}

// A list field's values are never counted, so only a field the facet function can count asks for its counts.
export function ChoiceEditor(props: ListProps) {
  const { facets } = useFeatures();
  if (facets && isCountedFacetField(props.field)) {
    return <CountedChoiceList {...props} />;
  }
  return <ChoiceList {...props} counts={null} />;
}

export function ToggleEditor({
  field,
  values,
  disabled,
  onValuesChange,
}: ListProps) {
  const format = useFormat();
  return (
    <ToggleGroup
      multiple
      className="qg-toggles"
      aria-label={format("field-filter", { label: field.label })}
      value={values.filter((value): value is string => value !== null)}
      disabled={disabled}
      onValueChange={(next: string[]) => onValuesChange(next)}
      data-filter={field.key}
    >
      {(field.options ?? []).map((option) => (
        <Toggle
          key={option.value}
          value={option.value}
          className="qg-toggle"
          data-option={option.value}
        >
          <bdi>{option.label}</bdi>
        </Toggle>
      ))}
    </ToggleGroup>
  );
}

const SWITCH_ON = "true";

interface SwitchEditorProps extends EditorProps {
  labelled?: boolean;
}

function SwitchControl({
  field,
  filter,
  disabled,
  labelled,
  onFilterChange,
}: SwitchEditorProps) {
  const on =
    filter !== null &&
    "values" in filter &&
    filter.values.length === 1 &&
    filter.values[0] === SWITCH_ON;
  return (
    <Switch
      aria-label={labelled ? field.label : undefined}
      checked={on}
      disabled={disabled}
      data-filter={field.key}
      onCheckedChange={(checked: boolean) =>
        onFilterChange(
          checked ? { field: field.key, op: "in", values: [SWITCH_ON] } : null,
        )
      }
    >
      <SwitchThumb />
    </Switch>
  );
}

export function SwitchEditor(props: SwitchEditorProps) {
  if (props.labelled) {
    return (
      <div className="qg-switch-row">
        <SwitchControl {...props} />
      </div>
    );
  }
  return (
    <label className="qg-switch-row">
      <bdi className="qg-filter-label">{props.field.label}</bdi>
      <SwitchControl {...props} />
    </label>
  );
}

interface SliderEditorProps extends EditorProps {
  filterDef: GridFilter;
}

function readBounds(
  field: BaseFieldDef,
  filter: Filter | null,
  low: number,
  high: number,
): [number, number] {
  const [min, max] = readPair(filter);
  return [
    fromNumberBound(field, min) ?? low,
    fromNumberBound(field, max) ?? high,
  ];
}

// The slider's ends are the def's bounds, and a thumb resting on its end leaves that side open, so a full range is no filter.
export function SliderEditor({
  field,
  filterDef,
  filter,
  disabled,
  onFilterChange,
}: SliderEditorProps) {
  const format = useFormat();
  const locale = useLocale();
  const currency = useCurrency();
  const low = filterDef.min ?? 0;
  const high = filterDef.max ?? 0;
  const bounds = readBounds(field, filter, low, high);
  const key = bounds.join("|");
  const [seen, setSeen] = useState(key);
  const [draft, setDraft] = useState(bounds);
  if (seen !== key) {
    setSeen(key);
    setDraft(bounds);
  }
  const entry = numberEntryOptions(field, resolveCurrency(field, currency));
  const commit = ([from, to]: number[]) => {
    const min = from <= low ? null : toNumberBound(field, from);
    const max = to >= high ? null : toNumberBound(field, to);
    onFilterChange(
      min === null && max === null
        ? null
        : { field: field.key, op: "between", min, max },
    );
  };
  return (
    <Slider
      className="qg-slider"
      aria-label={field.label}
      value={draft}
      min={low}
      max={high}
      step={filterDef.step ?? 1}
      format={entry.format}
      locale={locale}
      disabled={disabled}
      data-filter={field.key}
      onValueChange={(next: number | number[]) =>
        setDraft(
          Array.isArray(next) ? [next[0] ?? low, next[1] ?? high] : [low, high],
        )
      }
      onValueCommit={(next: number | number[]) =>
        commit(Array.isArray(next) ? next : [low, high])
      }
    >
      <SliderValue className="qg-slider-value" />
      <SliderControl className="qg-slider-control">
        <SliderTrack className="qg-slider-track">
          <SliderIndicator className="qg-slider-indicator" />
          <SliderThumb
            index={0}
            className="qg-slider-thumb"
            aria-label={format("slider-min", { label: field.label })}
            data-filter={`${field.key}.min`}
          />
          <SliderThumb
            index={1}
            className="qg-slider-thumb"
            aria-label={format("slider-max", { label: field.label })}
            data-filter={`${field.key}.max`}
          />
        </SliderTrack>
      </SliderControl>
    </Slider>
  );
}

interface PeriodListProps extends EditorProps {
  periods: Period[];
}

interface DatePeriodsProps extends PeriodListProps {
  between: FilterOp | null;
}

function PeriodList({
  field,
  filter,
  periods,
  disabled,
  onFilterChange,
}: PeriodListProps) {
  const format = useFormat();
  const current = filter && "period" in filter ? filter.period : null;
  return (
    <Listbox
      deselectable
      className="qg-presets"
      aria-label={format("preset-field", { label: field.label })}
      value={current}
      disabled={disabled}
      data-filter={`${field.key}.preset`}
      onValueChange={(next: unknown) =>
        onFilterChange(
          typeof next === "string"
            ? { field: field.key, op: "in_period", period: next }
            : null,
        )
      }
    >
      {periods.map((period) => (
        <ListboxItem
          key={period.key}
          value={period.key}
          className="qg-preset"
          data-option={period.key}
        >
          <bdi>{formatPeriod(format, period.key)}</bdi>
          <ListboxItemIndicator>
            <CheckIcon size={12} />
          </ListboxItemIndicator>
        </ListboxItem>
      ))}
    </Listbox>
  );
}

interface BetweenDatesProps extends PeriodListProps {
  op: FilterOp;
}

function BetweenDates(props: BetweenDatesProps) {
  const format = useFormat();
  const ranged = props.filter && "min" in props.filter ? props.filter : null;
  return (
    <div className="qg-date-custom">
      <bdi className="qg-date-custom-label">{format("date-custom")}</bdi>
      <DatePair {...props} op={ranged?.op ?? props.op} filter={ranged} />
    </div>
  );
}

export function DatePeriods({ between, ...props }: DatePeriodsProps) {
  if (between === null) {
    return <PeriodList {...props} />;
  }
  return (
    <div className="qg-date-filter">
      <PeriodList {...props} />
      <BetweenDates {...props} op={between} />
    </div>
  );
}
