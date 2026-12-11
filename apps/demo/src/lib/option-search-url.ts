import type { OptionSearch } from "@kikstart/filter-grid";

// The values asked for are listed under one name each; an empty list is still a list, so its presence is said apart.
export function writeOptionSearchToUrl(
  field: string,
  { query, values }: OptionSearch,
): URLSearchParams {
  const params = new URLSearchParams({ field });
  if (query !== undefined) {
    params.set("q", query);
  }
  if (values !== undefined) {
    params.set("values", String(values.length));
    for (const value of values) {
      params.append("value", value);
    }
  }
  return params;
}

export function readOptionSearchFromUrl(params: URLSearchParams): {
  field: string;
  search: OptionSearch;
} {
  const query = params.get("q");
  return {
    field: params.get("field") ?? "",
    search: {
      ...(query === null ? {} : { query }),
      ...(params.has("values") ? { values: params.getAll("value") } : {}),
    },
  };
}
