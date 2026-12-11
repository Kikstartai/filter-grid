import { describe, expect, test } from "bun:test";

import { SourceError } from "./problems.ts";
import { defaultQuery } from "./query-actions.ts";
import {
  readRowsRequestFromUrl,
  writeRowsRequestToUrl,
} from "./request-url.ts";
import { TEST_DEF } from "./grid-def.fixture.ts";

describe("a getRows request in a URL", () => {
  test("reads back as it was written", () => {
    const request = {
      ...defaultQuery(TEST_DEF),
      search: "acme",
      limit: 50,
      includeCount: true,
      includeTotals: false,
    };
    const params = writeRowsRequestToUrl(TEST_DEF, request);
    expect(params.get("totals")).toBeNull();
    expect(readRowsRequestFromUrl(TEST_DEF, params)).toEqual(request);
  });

  test("a query past the def's filters is refused with its code", () => {
    expect(() =>
      readRowsRequestFromUrl(
        TEST_DEF,
        new URLSearchParams("f.nowhere.in=x&limit=10"),
      ),
    ).toThrow(SourceError);
  });
});
