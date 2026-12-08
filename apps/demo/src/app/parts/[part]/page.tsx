import { notFound } from "next/navigation";
import { Suspense } from "react";

import {
  OrdersPart,
  OrdersPartPageSkeleton,
} from "@/core/orders/ui/orders-part";
import { toQueryString } from "@/lib/query-string";
import { isPartName, PART_NAMES } from "@/lib/site";

export const ensureStatic = "shell";

export function generateStaticParams() {
  return PART_NAMES.map((part) => ({ part }));
}

export default function OrdersPartPage({
  params,
  searchParams,
}: PageProps<"/parts/[part]">) {
  return (
    <Suspense fallback={<OrdersPartPageSkeleton />}>
      {params.then(({ part }) =>
        isPartName(part) ? (
          <OrdersPart
            part={part}
            queryString={searchParams.then(toQueryString)}
          />
        ) : (
          notFound()
        ),
      )}
    </Suspense>
  );
}
