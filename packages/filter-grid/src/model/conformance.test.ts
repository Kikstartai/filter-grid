import { describe, expect, test } from "bun:test";

import {
  CONFORMANCE_CASES,
  CONFORMANCE_DEF,
  CONFORMANCE_EDITABLE,
  CONFORMANCE_GROUP_CASES,
  CONFORMANCE_GROUP_DEF,
  CONFORMANCE_GROUP_ROWS,
  CONFORMANCE_ROWS,
  CONFORMANCE_TIME_ZONE,
  CONFORMANCE_TRANSITIONS,
  resolveConformanceResult,
  runConformanceCase,
} from "./conformance.ts";
import { createMemoryDataSource } from "./memory-source.fixture.ts";

const source = createMemoryDataSource(CONFORMANCE_DEF, CONFORMANCE_ROWS, {
  timeZone: CONFORMANCE_TIME_ZONE,
  transitions: CONFORMANCE_TRANSITIONS,
  editable: CONFORMANCE_EDITABLE,
});

describe("the memory source conforms", () => {
  for (const item of CONFORMANCE_CASES) {
    test(item.name, async () => {
      expect(await runConformanceCase(source, item)).toEqual(
        resolveConformanceResult(item),
      );
    });
  }
});

describe("the memory source keeps the same groups past the limit", () => {
  const grouped = createMemoryDataSource(
    CONFORMANCE_GROUP_DEF,
    CONFORMANCE_GROUP_ROWS,
  );
  for (const item of CONFORMANCE_GROUP_CASES) {
    test(item.name, async () => {
      expect(await runConformanceCase(grouped, item)).toEqual(
        resolveConformanceResult(item),
      );
    });
  }
});
