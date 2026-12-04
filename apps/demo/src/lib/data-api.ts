import { PostgrestClient } from "@supabase/postgrest-js";

import type { PostgrestClient as GridPostgrestClient } from "@kikstart/filter-grid-postgrest";

export function readDataApiUrl(): string {
  const url = process.env.NEXT_PUBLIC_FILTER_GRID_DATA_API_URL;
  if (!url) {
    throw new Error("NEXT_PUBLIC_FILTER_GRID_DATA_API_URL is not set");
  }
  return url;
}

export function createDataApiClient(
  token: string,
  url: string = readDataApiUrl(),
): GridPostgrestClient {
  return new PostgrestClient(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
}
