import { describe, expect, test } from "bun:test";

import {
  CONFORMANCE_CASES,
  CONFORMANCE_DEF,
  CONFORMANCE_ROWS,
  CONFORMANCE_TIME_ZONE,
  resolveConformanceResult,
  runConformanceCase,
} from "./conformance.ts";
import { createMemorySource } from "./memory-source.ts";

const source = createMemorySource(CONFORMANCE_DEF, CONFORMANCE_ROWS, {
  timeZone: CONFORMANCE_TIME_ZONE,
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
