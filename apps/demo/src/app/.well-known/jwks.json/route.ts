import { DATA_API_PUBLIC_JWK } from "@/lib/data-api-token";

export function GET(): Response {
  return Response.json({ keys: [DATA_API_PUBLIC_JWK] });
}
