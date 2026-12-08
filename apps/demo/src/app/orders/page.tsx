import { OrdersWorkspace } from "@/core/orders/ui/orders-workspace";
import { toQueryString } from "@/lib/query-string";

export default function OrdersPage({ searchParams }: PageProps<"/orders">) {
  return (
    <OrdersWorkspace
      title="Orders"
      queryString={searchParams.then(toQueryString)}
    />
  );
}
