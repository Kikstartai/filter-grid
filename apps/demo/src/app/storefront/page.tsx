import { StorefrontWorkspace } from "@/core/storefront/ui/storefront-workspace";

// The first page is the request's own: the whole route renders per request and blocks until that page is read, so the HTML holds it and works without script.
export const instant = false;

type SearchParams = Record<string, string | string[] | undefined>;

function toQueryString(params: SearchParams): string {
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) {
    for (const item of [value ?? []].flat()) {
      search.append(name, item);
    }
  }
  return search.toString();
}

export default async function StorefrontPage({
  searchParams,
}: PageProps<"/storefront">) {
  const params = await searchParams;
  return <StorefrontWorkspace queryString={toQueryString(params)} />;
}
