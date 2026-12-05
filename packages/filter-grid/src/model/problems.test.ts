import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import { describeProblem, SourceError, toProblem } from "./problems.ts";
import { FC_PARAMS, FC_TIMEOUT } from "./query.fixture.ts";

const arbitraryWord = fc.stringMatching(/^[a-z_]{1,10}$/);

describe("problem properties", () => {
  test(
    "a source error reads back as its code and params, and its message names both",
    () => {
      const params = fc.dictionary(
        arbitraryWord,
        fc.oneof(arbitraryWord, fc.integer()),
      );
      fc.assert(
        fc.property(arbitraryWord, params, (code, given) => {
          const error = new SourceError(code, given);
          expect(toProblem(error)).toEqual({ code, params: given });
          const words = error.message.split(" ");
          expect(words[0]).toBe(code);
          expect(words.slice(1).sort()).toEqual(
            Object.entries(given)
              .map(([name, value]) => `${name}=${value}`)
              .sort(),
          );
        }),
        FC_PARAMS,
      );
    },
    FC_TIMEOUT,
  );
});

describe("a problem", () => {
  test("any other error is a failed request", () => {
    expect(toProblem(new Error("boom"))).toEqual({
      code: "request_failed",
      params: {},
    });
    expect(toProblem("boom")).toEqual({ code: "request_failed", params: {} });
  });

  test("is written as its code then each param", () => {
    expect(describeProblem("too_many_values", { field: "tags", max: 3 })).toBe(
      "too_many_values field=tags max=3",
    );
    expect(describeProblem("request_failed", {})).toBe("request_failed");
  });
});
