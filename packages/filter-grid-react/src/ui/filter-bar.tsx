"use client";

import { Input, InputClear, InputGroup } from "@ui-sdk/react/input";
import { useState, type FormEvent, type ReactNode } from "react";

import {
  getFieldLabel,
  normalizeSearchInput,
  SEARCH_MAX_LENGTH,
  SEARCH_MIN_LENGTH,
} from "@kikstart/filter-grid";

import {
  useFilterGridActions,
  useFilterGridMeta,
} from "../provider/filter-grid-context.tsx";
import {
  useAvailabilityState,
  useCapabilities,
  useQueryState,
} from "../provider/filter-grid-hooks.ts";
import { FieldFrame, toReachableState } from "./field-frame.tsx";
import { XIcon } from "./icons.tsx";
import { useFormat } from "./messages.tsx";
import { GroupMenu, SortMenu } from "./sort-menu.tsx";

interface SearchHintProps {
  show: boolean;
  min: number;
  max: number;
}

function SearchHint({ show, min, max }: SearchHintProps) {
  const format = useFormat();
  if (!show) {
    return null;
  }
  return (
    <span className="qg-search-hint" role="status" data-search-hint>
      {format("search-hint", { min, max })}
    </span>
  );
}

interface SearchFormProps {
  fields: string[];
}

function SearchForm({ fields }: SearchFormProps) {
  const format = useFormat();
  const { def } = useFilterGridMeta();
  const query = useQueryState();
  const { dispatch } = useFilterGridActions();
  const { available, reason } = useAvailabilityState({ type: "search" });
  const disabled = !available;
  const [draft, setDraft] = useState(query.search ?? "");
  const [invalid, setInvalid] = useState(false);
  const apply = (text: string) => {
    const action = normalizeSearchInput(text);
    setInvalid(action === null);
    if (action) {
      dispatch(action);
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    apply(draft);
  };
  return (
    <FieldFrame
      name="search"
      type="search"
      label={format("search-filter")}
      disabled={disabled}
      reason={reason}
    >
      <form className="qg-search" role="search" onSubmit={submit}>
        <InputGroup className="qg-search-group">
          <Input
            className="qg-search-input"
            type="search"
            aria-label={format("search-filter")}
            placeholder={format("search-placeholder", {
              fields: fields.map((key) => getFieldLabel(def, key)).join(", "),
            })}
            data-filter="search"
            value={draft}
            {...toReachableState(disabled, reason)}
            onChange={(event) => {
              setDraft(event.target.value);
              setInvalid(false);
            }}
          />
          <InputClear
            className="qg-clear"
            aria-label={format("clear-search-filter")}
            data-filter-clear="search"
            onClick={() => {
              setDraft("");
              apply("");
            }}
          >
            <XIcon size={12} />
          </InputClear>
        </InputGroup>
        <SearchHint
          show={invalid}
          min={SEARCH_MIN_LENGTH}
          max={SEARCH_MAX_LENGTH}
        />
      </form>
    </FieldFrame>
  );
}

export function SearchFilter() {
  const query = useQueryState();
  const { searchFields } = useCapabilities();
  if (searchFields.length === 0) {
    return null;
  }
  return <SearchForm key={query.search ?? ""} fields={searchFields} />;
}

export interface FilterBarProps {
  label?: string;
  children?: ReactNode;
}

// The toolbar row: the search, the Sort and Group buttons, then whatever the application adds; the filters themselves sit in the pill bar or the sidebar.
export function FilterBar({ label, children }: FilterBarProps) {
  const format = useFormat();
  return (
    <div
      className="qg-filter-bar"
      role="group"
      aria-label={label ?? format("filters")}
      data-part="filter-bar"
    >
      <SearchFilter />
      <SortMenu />
      <GroupMenu />
      {children}
    </div>
  );
}
