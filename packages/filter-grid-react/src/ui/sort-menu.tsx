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
  listSortableFields,
  type Sort,
  type SortDirection,
} from "@kikstart/filter-grid";
import { formatSortEntry } from "@kikstart/filter-grid/messages";

import {
  useFilterGridActions,
  useFilterGridMeta,
} from "../provider/filter-grid-context.tsx";
import {
  useAvailability,
  useCapabilities,
  useEditLock,
  useGridLayout,
  useQueryState,
} from "../provider/filter-grid-hooks.ts";
import { ChevronDownIcon, XIcon } from "./icons.tsx";
import { useFormat } from "./messages.tsx";

const DIRECTIONS: SortDirection[] = ["asc", "desc"];
const REMOVE_PREFIX = "remove:";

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
    <bdi className="qg-count-pill" data-sort-more={count}>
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
        <MenuGroupLabel>{format("sorted-by")}</MenuGroupLabel>
        {sorts.map((sort) => (
          <MenuItem
            key={sort.field}
            value={`${REMOVE_PREFIX}${sort.field}`}
            aria-label={format("sort-remove", {
              label: getFieldLabel(def, sort.field),
            })}
            data-sort-remove={sort.field}
          >
            <bdi className="qg-menu-item-text">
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

// One button reads the sort and picks it: each sortable field twice, once per direction, in its type's words, and a pick replaces the whole sort.
export function SortMenu() {
  const format = useFormat();
  const { def } = useFilterGridMeta();
  const query = useQueryState();
  const capabilities = useCapabilities();
  const availability = useAvailability();
  const reason = useEditLock();
  const { dispatch } = useFilterGridActions();
  const fields = listSortableFields(def).filter((field) =>
    capabilities.sortFields.includes(field.key),
  );
  if (fields.length === 0) {
    return null;
  }
  const [lead] = query.sort;
  const extra = query.sort.length - 1;
  const entry = formatSortEntry(format, def, lead);
  const run = (value: string) => {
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
        className="qg-toolbar-button"
        disabled={reason !== null}
        focusableWhenDisabled
        aria-description={
          reason ??
          (extra > 0
            ? format("sort-button-more", { entry, count: extra })
            : undefined)
        }
        data-part="sort-button"
      >
        <bdi className="qg-toolbar-button-text">
          {format("sort-button", { entry })}
        </bdi>
        <SortMore count={extra} />
        <ChevronDownIcon size={12} />
      </MenuTrigger>
      <MenuContent align="start" data-part="sort-menu">
        <SortedList sorts={query.sort} />
        <MenuRadioGroup
          value={query.sort.length === 1 ? toEntryValue(lead) : null}
          onValueChange={(value: string) => {
            const sort = fromEntryValue(value);
            if (sort) {
              dispatch({ type: "setSort", ...sort });
            }
          }}
        >
          <MenuGroupLabel>{format("sort-choices")}</MenuGroupLabel>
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
                  <MenuItemIndicator>
                    <span aria-hidden="true">✓</span>
                  </MenuItemIndicator>
                  <bdi className="qg-menu-item-text">
                    {formatSortEntry(format, def, sort)}
                  </bdi>
                </MenuRadioItem>
              );
            }),
          )}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}

const NO_GROUP = "";

interface ThenGroupMenuProps {
  lead: string | null;
  second: string | null;
}

function ThenGroupMenu({ lead, second }: ThenGroupMenuProps) {
  const format = useFormat();
  const { def } = useFilterGridMeta();
  const capabilities = useCapabilities();
  const availability = useAvailability();
  const { dispatch } = useFilterGridActions();
  const fields = capabilities.groupFields.filter((key) => key !== lead);
  if (lead === null || fields.length === 0) {
    return null;
  }
  return (
    <>
      <MenuSeparator />
      <MenuRadioGroup
        value={second ?? NO_GROUP}
        onValueChange={(value: string) =>
          dispatch({
            type: "setSubgroup",
            field: value === NO_GROUP ? null : value,
          })
        }
      >
        <MenuGroupLabel>{format("then-by")}</MenuGroupLabel>
        <MenuRadioItem value={NO_GROUP} closeOnSelect data-subgroup-entry="">
          <MenuItemIndicator>
            <span aria-hidden="true">✓</span>
          </MenuItemIndicator>
          <bdi className="qg-menu-item-text">{format("group-none")}</bdi>
        </MenuRadioItem>
        {fields.map((key) => (
          <MenuRadioItem
            key={key}
            value={key}
            disabled={!availability.subgroups.includes(key) && second !== key}
            closeOnSelect
            data-subgroup-entry={key}
          >
            <MenuItemIndicator>
              <span aria-hidden="true">✓</span>
            </MenuItemIndicator>
            <bdi className="qg-menu-item-text">{getFieldLabel(def, key)}</bdi>
          </MenuRadioItem>
        ))}
      </MenuRadioGroup>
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
  const [lead = null, second = null] = query.group;
  const text = format("group-button", {
    count: query.group.length,
    label: lead === null ? "" : getFieldLabel(def, lead),
    then: second === null ? "" : getFieldLabel(def, second),
  });
  return (
    <Menu>
      <MenuTrigger
        className="qg-toolbar-button"
        disabled={reason !== null}
        focusableWhenDisabled
        aria-description={reason ?? undefined}
        data-part="group-button"
        data-active={lead === null ? undefined : ""}
      >
        <bdi className="qg-toolbar-button-text">{text}</bdi>
        <ChevronDownIcon size={12} />
      </MenuTrigger>
      <MenuContent align="start" data-part="group-menu">
        <MenuRadioGroup
          value={lead ?? NO_GROUP}
          onValueChange={(value: string) =>
            dispatch({
              type: "setGroup",
              field: value === NO_GROUP ? null : value,
            })
          }
        >
          <MenuGroupLabel>{format("group-by")}</MenuGroupLabel>
          <MenuRadioItem value={NO_GROUP} closeOnSelect data-group-entry="">
            <MenuItemIndicator>
              <span aria-hidden="true">✓</span>
            </MenuItemIndicator>
            <bdi className="qg-menu-item-text">{format("group-none")}</bdi>
          </MenuRadioItem>
          {capabilities.groupFields.map((key) => (
            <MenuRadioItem
              key={key}
              value={key}
              disabled={!availability.groups.includes(key) && lead !== key}
              closeOnSelect
              data-group-entry={key}
            >
              <MenuItemIndicator>
                <span aria-hidden="true">✓</span>
              </MenuItemIndicator>
              <bdi className="qg-menu-item-text">{getFieldLabel(def, key)}</bdi>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
        <ThenGroupMenu lead={lead} second={second} />
      </MenuContent>
    </Menu>
  );
}

// Only the table draws groups, so the button is there only in the table layout.
export function GroupMenu() {
  const capabilities = useCapabilities();
  const layout = useGridLayout();
  if (capabilities.groupFields.length === 0 || layout !== "table") {
    return null;
  }
  return <GroupButton />;
}
