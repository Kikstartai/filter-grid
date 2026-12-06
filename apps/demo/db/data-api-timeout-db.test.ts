import { describe, expect, test } from "bun:test";
import { PostgrestClient } from "@supabase/postgrest-js";

import { ORDERS_RELATION } from "../src/core/orders/orders-grid-def";
import { readDataApiUrl } from "../src/lib/data-api";
import { signAnonymousToken } from "../src/lib/data-api-token";

// A back-referencing pattern makes Postgres backtrack through every note, far longer than any timeout the Data API runs under.
const SLOW_PATTERN = "(.*)(.*)(.*)\\1\\2\\3$";
const WAIT_MS = 30_000;

describe("the Data API as the anonymous role", () => {
  test(
    "a statement too slow for the database is cancelled there and answered with 57014, whatever the browser asked",
    async () => {
      const { token } = await signAnonymousToken();
      const client = new PostgrestClient(readDataApiUrl(), {
        headers: { Authorization: `Bearer ${token}` },
      });
      const started = Date.now();
      const response = await client
        .from(ORDERS_RELATION)
        .select("count()")
        .filter("note", "imatch", SLOW_PATTERN);
      expect(response.error?.code).toBe("57014");
      expect(Date.now() - started).toBeLessThan(WAIT_MS);
    },
    WAIT_MS + 5000,
  );
});
