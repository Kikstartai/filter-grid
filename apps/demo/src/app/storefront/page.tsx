import { StorefrontWorkspace } from "@/core/storefront/ui/storefront-workspace";
import { toQueryString } from "@/lib/query-string";

// The route blocks until the request's first page is read, so the HTML holds it and works without script.
export const instant = false;

export default async function StorefrontPage({
  searchParams,
}: PageProps<"/storefront">) {
  const params = await searchParams;
  return <StorefrontWorkspace queryString={toQueryString(params)} />;
}
