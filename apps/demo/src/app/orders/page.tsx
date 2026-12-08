import { OrdersWorkspace } from "@/core/orders/ui/orders-workspace";

export const ensureStatic = "shell";

export default function OrdersPage({ searchParams }: PageProps<"/orders">) {
  return <OrdersWorkspace title="Orders" searchParams={searchParams} />;
}
