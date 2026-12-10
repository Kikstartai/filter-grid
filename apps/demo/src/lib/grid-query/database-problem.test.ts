import { describe, expect, test } from "bun:test";

import { toDatabaseProblem } from "./database-problem";

describe("a Postgres code as a problem", () => {
  test("a statement timeout is query_timeout unless the request was dropped, a missing reference is not_an_option, and anything else is no problem", () => {
    expect(toDatabaseProblem({ code: "57014" }, false)?.code).toBe(
      "query_timeout",
    );
    expect(toDatabaseProblem({ code: "57014" }, true)).toBeNull();
    expect(toDatabaseProblem({ code: "23503" }, false)?.code).toBe(
      "not_an_option",
    );
    expect(toDatabaseProblem({ code: "23505" }, false)).toBeNull();
    expect(toDatabaseProblem(null, false)).toBeNull();
  });
});
