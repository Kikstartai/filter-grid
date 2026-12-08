import { RestyledWorkspace } from "@/core/orders/ui/restyled-workspace";

export const ensureStatic = "shell";

export default function RestyledPage({ searchParams }: PageProps<"/restyled">) {
  return <RestyledWorkspace searchParams={searchParams} />;
}
