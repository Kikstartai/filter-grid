import { describe, expect, test } from "bun:test";

import type { RowsRequest } from "./data-source.ts";
import { SourceError } from "./problems.ts";
import { defaultQuery } from "./query-actions.ts";
import {
  readLanesRequestFromUrl,
  readOptionsRequestFromUrl,
  readRowsRequestFromUrl,
  writeLanesRequestToUrl,
  writeOptionsRequestToUrl,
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

  test("a literal period's open upper bound reads back open", () => {
    const request: RowsRequest = {
      ...defaultQuery(TEST_DEF),
      filters: [
        {
          field: "created_at",
          op: "between" as const,
          min: "2026-11-01T00:00:00Z",
          max: "2026-12-01T00:00:00Z",
          maxOpen: true,
        },
      ],
      limit: 50,
      includeCount: false,
      includeTotals: false,
    };
    expect(
      readRowsRequestFromUrl(
        TEST_DEF,
        writeRowsRequestToUrl(TEST_DEF, request),
      ),
    ).toEqual(request);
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

describe("a getLanes request in a URL", () => {
  test("reads back as it was written, every lane in its order", () => {
    const request = {
      ...defaultQuery(TEST_DEF),
      lanes: ["b", "a"],
      limit: 20,
      includeCounts: true,
      includeTransitions: true,
    };
    expect(
      readLanesRequestFromUrl(
        TEST_DEF,
        writeLanesRequestToUrl(TEST_DEF, request),
      ),
    ).toEqual(request);
  });
});

describe("a getOptions request in a URL", () => {
  test("reads back as it was written, an empty list of values still a list", () => {
    for (const request of [
      { field: "status", search: { query: "op" } },
      { field: "status", search: { values: [] } },
      { field: "status", search: { values: ["open", "done"] } },
    ]) {
      expect(
        readOptionsRequestFromUrl(writeOptionsRequestToUrl(request)),
      ).toEqual(request);
    }
  });
});

describe("a getRows request read from a URL", () => {
  test("refuses a filter on a field the def neither filters nor groups by", () => {
    const def = { ...TEST_DEF, filters: [], groups: [] };
    const params = writeRowsRequestToUrl(TEST_DEF, {
      ...defaultQuery(TEST_DEF),
      filters: [{ field: TEST_DEF.fields[0].key, op: "blank" }],
      limit: 50,
      includeCount: false,
      includeTotals: false,
    });
    expect(() => readRowsRequestFromUrl(def, params)).toThrow(SourceError);
  });
});
