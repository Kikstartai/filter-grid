import { OrdersWorkspace } from "@/core/orders/ui/orders-workspace";

export const ensureStatic = "shell";

export default function RtlPage({ searchParams }: PageProps<"/rtl">) {
  return (
    <OrdersWorkspace
      title="Orders, right to left"
      dir="rtl"
      searchParams={searchParams}
    />
  );
}
