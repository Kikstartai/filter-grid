import { OrdersWorkspace } from "@/core/orders/ui/orders-workspace";
import { toQueryString } from "@/lib/query-string";

export default function RtlPage({ searchParams }: PageProps<"/rtl">) {
  return (
    <OrdersWorkspace
      title="Orders, right to left"
      dir="rtl"
      queryString={searchParams.then(toQueryString)}
    />
  );
}
