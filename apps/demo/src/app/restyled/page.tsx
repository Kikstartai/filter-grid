import { RestyledWorkspace } from "@/core/orders/ui/restyled-workspace";
import { toQueryString } from "@/lib/query-string";

export default function RestyledPage({ searchParams }: PageProps<"/restyled">) {
  return <RestyledWorkspace queryString={searchParams.then(toQueryString)} />;
}
