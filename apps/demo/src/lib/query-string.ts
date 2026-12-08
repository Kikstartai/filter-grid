export type SearchParams = Record<string, string | string[] | undefined>;

export function toQueryString(params: SearchParams): string {
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) {
    for (const item of [value ?? []].flat()) {
      search.append(name, item);
    }
  }
  return search.toString();
}
