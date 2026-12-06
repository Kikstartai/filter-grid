import { describe, expect, test } from "bun:test";

import {
  CONFORMANCE_CASES,
  CONFORMANCE_DEF,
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
