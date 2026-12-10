"use client";

import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "@ui-sdk/react/menu";

import {
  getFieldLabel,
  isBoardOrderFixed,
  isDefaultSort,
  listGroupLevelFields,
  listOfferedSorts,
  type BaseFieldDef,
  type Sort,
  type SortDirection,
} from "@kikstart/filter-grid";
import {
  formatSortEntry,
  type MessageKey,
} from "@kikstart/filter-grid/messages";

import {
  useFilterGridActions,
  useFilterGridMeta,
} from "../provider/filter-grid-context.tsx";
import {
  useAvailability,
  useCapabilities,
  useEditLock,
  useGridDisplay,
  useQueryState,
} from "../provider/filter-grid-hooks.ts";
import { ChevronDownIcon, XIcon } from "./icons.tsx";
import { readViewVariable } from "./layout-paint.ts";
import { useFormat } from "./messages.tsx";

const DIRECTIONS: SortDirection[] = ["asc", "desc"];
const REMOVE_PREFIX = "remove:";
const RESET_SORT = "reset-sort";

function toEntryValue(sort: Sort): string {
  return `${sort.field}:${sort.direction}`;
}

function fromEntryValue(value: string): Sort | null {
  const at = value.lastIndexOf(":");
  const direction = value.slice(at + 1);
  if (at < 0 || (direction !== "asc" && direction !== "desc")) {
    return null;
  }
  return { field: value.slice(0, at), direction };
}

interface SortMoreProps {
  count: number;
}

function SortMore({ count }: SortMoreProps) {
  const format = useFormat();
  if (count === 0) {
    return null;
  }
  return (
    <bdi className="fg-count-pill" data-sort-more={count}>
      {format("sort-more", { count })}
    </bdi>
  );
}

interface SortedListProps {
  sorts: Sort[];
}

function SortedList({ sorts }: SortedListProps) {
  const format = useFormat();
  const { def } = useFilterGridMeta();
  if (sorts.length < 2) {
    return null;
  }
  return (
    <>
      <MenuGroup>
        <MenuGroupLabel>
          <bdi>{format("sorted-by")}</bdi>
        </MenuGroupLabel>
        {sorts.map((sort) => (
          <MenuItem
            key={sort.field}
            value={`${REMOVE_PREFIX}${sort.field}`}
            aria-label={format("sort-remove", {
              label: getFieldLabel(def, sort.field),
            })}
            data-sort-remove={sort.field}
          >
            <bdi className="fg-menu-item-text">
              {formatSortEntry(format, def, sort)}
            </bdi>
            <XIcon size={12} />
          </MenuItem>
        ))}
      </MenuGroup>
      <MenuSeparator />
    </>
  );
}

interface SortChoicesProps {
  fields: BaseFieldDef[];
  sorts: Sort[];
}

function SortChoices({ fields, sorts }: SortChoicesProps) {
  const format = useFormat();
  const { def } = useFilterGridMeta();
  const availability = useAvailability();
  const { dispatch } = useFilterGridActions();
  return (
    <MenuRadioGroup
      value={sorts.length === 1 ? toEntryValue(sorts[0]) : null}
      onValueChange={(value: string) => {
        const sort = fromEntryValue(value);
        if (sort) {
          dispatch({ type: "setSort", ...sort });
        }
      }}
    >
      <MenuGroupLabel>
        <bdi>{format("sort-choices")}</bdi>
      </MenuGroupLabel>
      {fields.flatMap((field) =>
        DIRECTIONS.map((direction) => {
          const sort = { field: field.key, direction };
          const value = toEntryValue(sort);
          return (
            <MenuRadioItem
              key={value}
              value={value}
              closeOnSelect
              disabled={!availability.sorts.includes(field.key)}
              data-sort-entry={value}
            >
              <MenuItemIndicator />
              <bdi className="fg-menu-item-text">
                {formatSortEntry(format, def, sort)}
              </bdi>
            </MenuRadioItem>
          );
        }),
      )}
    </MenuRadioGroup>
  );
}

export function DefaultSortItem() {
  const format = useFormat();
  const { def } = useFilterGridMeta();
  const query = useQueryState();
  if (isDefaultSort(def, query.sort)) {
    return null;
  }
  return (
    <>
      <MenuSeparator />
      <MenuItem value={RESET_SORT} data-sort-reset="">
        <bdi className="fg-menu-item-text">{format("default-sort")}</bdi>
      </MenuItem>
    </>
  );
}

function SortButton() {
  const format = useFormat();
  const { def, urlPrefix } = useFilterGridMeta();
  const display = useGridDisplay();
  const query = useQueryState();
  const capabilities = useCapabilities();
  const reason = useEditLock();
  const { dispatch } = useFilterGridActions();
  const fields = listOfferedSorts(def, capabilities);
  if (fields.length === 0) {
    return null;
  }
  const [lead] = query.sort;
  const extra = query.sort.length - 1;
  const entry = formatSortEntry(format, def, lead);
  const run = (value: string) => {
    if (value === RESET_SORT) {
      dispatch({ type: "resetSort" });
      return;
    }
    if (value.startsWith(REMOVE_PREFIX)) {
      dispatch({
        type: "removeSort",
        field: value.slice(REMOVE_PREFIX.length),
      });
    }
  };
  return (
    <Menu onAction={run}>
      <MenuTrigger
        className="fg-toolbar-button"
        disabled={reason !== null}
        focusableWhenDisabled
        aria-description={
          reason ??
          (extra > 0
            ? format("sort-button-more", { entry, count: extra })
            : undefined)
        }
        data-part="sort-button"
        style={{
          display: readViewVariable(urlPrefix, display, "sort", "inline-flex"),
        }}
      >
        <bdi className="fg-toolbar-button-text">
          {format("sort-button", { entry })}
        </bdi>
        <SortMore count={extra} />
        <ChevronDownIcon size={12} />
      </MenuTrigger>
      <MenuContent align="start" data-part="sort-menu">
        <SortedList sorts={query.sort} />
        <SortChoices fields={fields} sorts={query.sort} />
        <DefaultSortItem />
      </MenuContent>
    </Menu>
  );
}

const GROUP_PREFIX = "group:";
const THEN_PREFIX = "then:";

// Menu items are keyed by value across the whole menu, so each level's values carry their own prefix.
function readLevel(value: string, prefix: string): string | null {
  const key = value.slice(prefix.length);
  return key === "" ? null : key;
}

interface GroupLevelProps {
  level: number;
  prefix: string;
  label: MessageKey;
  value: string | null;
  fields: string[];
  available: string[];
  marker: string;
  onPick: (field: string | null) => void;
}

function GroupLevel({
  level,
  prefix,
  label,
  value,
  fields,
  available,
  marker,
  onPick,
}: GroupLevelProps) {
  const format = useFormat();
  const { def } = useFilterGridMeta();
  return (
    <MenuRadioGroup
      value={prefix + (value ?? "")}
      onValueChange={(next: string) => onPick(readLevel(next, prefix))}
    >
      <MenuGroupLabel>
        <bdi>{format(label)}</bdi>
      </MenuGroupLabel>
      <MenuRadioItem
        value={prefix}
        closeOnSelect
        data-group-level={level}
        {...{ [marker]: "" }}
      >
        <MenuItemIndicator />
        <bdi className="fg-menu-item-text">{format("group-none")}</bdi>
      </MenuRadioItem>
      {fields.map((key) => (
        <MenuRadioItem
          key={key}
          value={prefix + key}
          disabled={!available.includes(key) && value !== key}
          closeOnSelect
          data-group-level={level}
          {...{ [marker]: key }}
        >
          <MenuItemIndicator />
          <bdi className="fg-menu-item-text">{getFieldLabel(def, key)}</bdi>
        </MenuRadioItem>
      ))}
    </MenuRadioGroup>
  );
}

interface ThenGroupMenuProps {
  level: number;
}

function ThenGroupMenu({ level }: ThenGroupMenuProps) {
  const query = useQueryState();
  const capabilities = useCapabilities();
  const availability = useAvailability();
  const { dispatch } = useFilterGridActions();
  const fields = listGroupLevelFields(
    capabilities.groupFields,
    query.group,
    level,
  );
  if (fields.length === 0) {
    return null;
  }
  return (
    <>
      <MenuSeparator />
      <GroupLevel
        level={level}
        prefix={`${THEN_PREFIX}${level}:`}
        label="then-by"
        value={query.group[level] ?? null}
        fields={fields}
        available={availability.subgroups[level - 1] ?? []}
        marker="data-subgroup-entry"
        onPick={(field) => dispatch({ type: "setSubgroup", field, level })}
      />
      <ThenGroupMenu level={level + 1} />
    </>
  );
}

function GroupButton() {
  const format = useFormat();
  const { def } = useFilterGridMeta();
  const query = useQueryState();
  const capabilities = useCapabilities();
  const availability = useAvailability();
  const reason = useEditLock();
  const { dispatch } = useFilterGridActions();
  const [lead = null] = query.group;
  const [first = "", ...rest] = query.group.map((key) =>
    getFieldLabel(def, key),
  );
  const path = rest.reduce(
    (joined, label) => format("group-path", { path: joined, label }),
    first,
  );
  const text = format("group-button", { count: query.group.length, path });
  return (
    <Menu>
      <MenuTrigger
        className="fg-toolbar-button"
        disabled={reason !== null}
        focusableWhenDisabled
        aria-description={reason ?? undefined}
        data-part="group-button"
        data-active={lead === null ? undefined : ""}
      >
        <bdi className="fg-toolbar-button-text">{text}</bdi>
        <ChevronDownIcon size={12} />
      </MenuTrigger>
      <MenuContent align="start" data-part="group-menu">
        <GroupLevel
          level={0}
          prefix={GROUP_PREFIX}
          label="group-by"
          value={lead}
          fields={capabilities.groupFields}
          available={availability.groups}
          marker="data-group-entry"
          onPick={(field) => dispatch({ type: "setGroup", field })}
        />
        <ThenGroupMenu level={1} />
      </MenuContent>
    </Menu>
  );
}

export function SortMenu() {
  const { def, source } = useFilterGridMeta();
  const query = useQueryState();
  const layout = useGridDisplay();
  if (layout === "board" && isBoardOrderFixed(def, query, source)) {
    return null;
  }
  return <SortButton />;
}

export function GroupMenu() {
  const capabilities = useCapabilities();
  const layout = useGridDisplay();
  if (capabilities.groupFields.length === 0 || layout !== "table") {
    return null;
  }
  return <GroupButton />;
}
