import { signAnonymousToken } from "@/lib/data-api-token";

export async function POST(): Promise<Response> {
  return Response.json(await signAnonymousToken(), {
    headers: { "cache-control": "no-store" },
  });
}
