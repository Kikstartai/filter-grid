import { describe, expect, test } from "bun:test";
import fc from "fast-check";

import { BUILT_IN_PERIODS } from "./periods.ts";
import { isDefaultSort } from "./grid-def.ts";
import { toLiteralQuery } from "./literal-filters.ts";
import { FILTER_OPS } from "./operators.ts";
import { defaultQuery } from "./query-actions.ts";
import type { QueryState } from "./query-state.ts";
import {
  GRID_DISPLAYS,
  normalizeDisplay,
  normalizeQuery,
  type GridDisplay,
} from "./query-store.ts";
import { decodeQuery, encodeQuery, listQueryKeys } from "./query-url.ts";
import { validateQueryValues } from "./query-validate.ts";
import {
  arbitraryQuery,
  arbitrarySorts,
  arbitraryText,
  FC_PARAMS,
  FC_TIMEOUT,
  SEPARATORS,
  WIDE_CAPABILITIES,
  WIDE_DEF,
} from "./query.fixture.ts";
import { encodeUrlState, readUrlState } from "./url-state.ts";

const DEF = WIDE_DEF;
const CAPABILITIES = WIDE_CAPABILITIES;
const PARAMS = FC_PARAMS;
const TIMEOUT = FC_TIMEOUT;
const KEY_NAMES = ["q", "sort", "match", "group", "cursor"];
const OLD_PREFIXES = ["f.", "o.", "r.", "c.", "nc.", "sw.", "ew.", "ne."];
const BLANK_TOKEN = "_empty";
const text = arbitraryText;

const fieldKey = fc.oneof(
  fc.constantFrom(...DEF.fields.map((field) => field.key)),
  text,
);

const arbitraryName = fc.oneof(
  fc
    .tuple(fieldKey, fc.oneof(fc.constantFrom(...FILTER_OPS), text))
    .map(([key, op]) => `f.${key}.${op}`),
  fc
    .tuple(fc.constantFrom(...OLD_PREFIXES), fieldKey)
    .map(([prefix, key]) => `${prefix}${key}`),
  fc.constantFrom(...KEY_NAMES),
  text,
);

const arbitraryValue = fc.oneof(
  fc.constantFrom(
    "",
    "any",
    "all",
    BLANK_TOKEN,
    "_not_empty",
    "!open",
    "open",
    "true",
    "..",
    "!..",
    "(..)",
    "!(1..2)",
    "1..2",
    "1..2..3",
    "2024-02-30..2024-03-01",
    "total.asc,created_at.desc",
    "name.asc,name.desc",
    ",,",
    ".asc",
    ...BUILT_IN_PERIODS,
  ),
  fc
    .array(fc.oneof(fc.constantFrom(...SEPARATORS), fc.integer().map(String)), {
      maxLength: 6,
    })
    .map((parts) => parts.join("")),
  text,
  fc.string({ unit: "binary", maxLength: 20 }),
);

const arbitraryPair = fc.tuple(arbitraryName, arbitraryValue);

const arbitraryMixedPairs = fc
  .tuple(
    arbitraryQuery.map((query) => [...encodeQuery(DEF, query)]),
    fc.array(arbitraryPair, { maxLength: 3 }),
  )
  .chain(([valid, junk]) => {
    const pairs = [...valid, ...junk, ...valid.slice(0, 2)];
    return fc.shuffledSubarray(pairs, { minLength: pairs.length });
  });

const arbitraryParams: fc.Arbitrary<URLSearchParams> = fc
  .oneof(fc.array(arbitraryPair, { maxLength: 16 }), arbitraryMixedPairs)
  .map((pairs) => new URLSearchParams(pairs));

function toUrl(query: QueryState): string {
  return encodeQuery(DEF, query).toString();
}

function fromUrl(url: string): QueryState {
  return decodeQuery(DEF, new URLSearchParams(url));
}

function expectValid(query: QueryState): void {
  expect(validateQueryValues(DEF, toLiteralQuery(DEF, query, null))).toBeNull();
  expect(normalizeQuery(DEF, CAPABILITIES, query)).toBe(query);
}

describe("query url examples", () => {
  test("an empty cursor survives the round trip", () => {
    const query: QueryState = { ...defaultQuery(DEF), cursor: "" };
    expectValid(query);
    expect(fromUrl(toUrl(query))).toEqual(query);
  });

  test("or blank is a token in the list, and a valueless operator has an empty value", () => {
    const query: QueryState = {
      ...defaultQuery(DEF),
      filters: [
        { field: "category", op: "in", values: ["a", null] },
        { field: "note", op: "blank" },
      ],
    };
    expectValid(query);
    expect(toUrl(query)).toBe(
      "f.category.in=a&f.category.in=_empty&f.note.blank=",
    );
    expect(fromUrl(toUrl(query))).toEqual(query);
  });

  test("the keys of the old bucket model, the old operator names and unknown operators are ignored", () => {
    const old = [
      "f.status=open",
      "f.status=!open",
      "f.note=_not_empty",
      "r.total=5..9",
      "r.created_at=last-7-days",
      "c.name=acme",
      "nc.name=acme",
      "sw.name=ac",
      "ew.name=me",
      "ne.name=acme",
      "o.tags=a",
      "f.total.like=5",
      "f..eq=5",
      "f.total.greater_than=5",
      "f.total.less_or_equal=9",
      "f.name.equals=x",
      "f.name.not_equals=x",
      "f.tags.any_of=a",
    ].join("&");
    expect(fromUrl(old)).toEqual(defaultQuery(DEF));
  });
});

describe("layout default", () => {
  const query = defaultQuery(DEF);

  function writeLayout(
    layout: GridDisplay,
    defaultDisplay: GridDisplay,
  ): string {
    return encodeUrlState(
      DEF,
      CAPABILITIES,
      { query, display: layout, edit: false, row: null },
      defaultDisplay,
    );
  }

  test("with no layout in the url the default is the layout", () => {
    for (const defaultDisplay of GRID_DISPLAYS) {
      expect(readUrlState(DEF, CAPABILITIES, "", defaultDisplay).display).toBe(
        defaultDisplay,
      );
    }
    expect(readUrlState(DEF, CAPABILITIES, "").display).toBe("table");
  });

  test("a valid layout in the url wins over the default, and an invalid one falls back to it", () => {
    expect(
      readUrlState(DEF, CAPABILITIES, "layout=table", "list").display,
    ).toBe("table");
    expect(readUrlState(DEF, CAPABILITIES, "layout=grid", "list").display).toBe(
      "list",
    );
  });

  test("an edit link with no layout opens the table in Edit mode whatever the default", () => {
    const state = readUrlState(DEF, CAPABILITIES, "edit=1", "list");
    expect(state).toMatchObject({ display: "table", edit: true });
    expect(encodeUrlState(DEF, CAPABILITIES, state, "list")).toBe(
      "layout=table&edit=1",
    );
  });

  test("the layout is written only when it differs from the default", () => {
    expect(writeLayout("list", "list")).toBe("");
    expect(writeLayout("table", "list")).toBe("layout=table");
    expect(writeLayout("table", "table")).toBe("");
    expect(writeLayout("board", "table")).toBe("layout=board");
  });

  test("a default the grid has no layout for falls back to table", () => {
    expect(normalizeDisplay("grid")).toBe("table");
    expect(normalizeDisplay(undefined)).toBe("table");
    expect(normalizeDisplay("list")).toBe("list");
  });
});

describe("query url properties", () => {
  test(
    "every layout survives the round trip under every default",
    () => {
      const layout = fc.constantFrom(...GRID_DISPLAYS);
      fc.assert(
        fc.property(
          arbitraryQuery,
          layout,
          layout,
          (query, current, defaultDisplay) => {
            const url = encodeUrlState(
              DEF,
              CAPABILITIES,
              { query, display: current, edit: false, row: null },
              defaultDisplay,
            );
            expect(new URLSearchParams(url).has("layout")).toBe(
              current !== defaultDisplay,
            );
            expect(
              readUrlState(DEF, CAPABILITIES, url, defaultDisplay).display,
            ).toBe(current);
          },
        ),
        PARAMS,
      );
    },
    TIMEOUT,
  );

  test(
    "a valid query survives the round trip",
    () => {
      fc.assert(
        fc.property(arbitraryQuery, (query) => {
          expectValid(query);
          expect(fromUrl(toUrl(query))).toEqual(query);
        }),
        PARAMS,
      );
    },
    TIMEOUT,
  );

  test(
    "two valid queries are equal exactly when their urls are",
    () => {
      const pair = arbitraryQuery.chain((first) =>
        fc.tuple(
          fc.constant(first),
          fc.oneof(
            arbitraryQuery,
            fc.constant(structuredClone(first)),
            fc.constant(fromUrl(toUrl(first))),
          ),
        ),
      );
      fc.assert(
        fc.property(pair, ([first, second]) => {
          expectValid(second);
          expect(toUrl(first)).toBe(toUrl(first));
          expect(toUrl(first) === toUrl(second)).toBe(
            Bun.deepEquals(first, second),
          );
        }),
        PARAMS,
      );
    },
    TIMEOUT,
  );

  test(
    "a valid query writes only the keys its capabilities list",
    () => {
      const names = new Set(listQueryKeys(CAPABILITIES).map((key) => key.name));
      fc.assert(
        fc.property(arbitraryQuery, (query) => {
          for (const name of encodeQuery(DEF, query).keys()) {
            expect(names.has(name)).toBe(true);
          }
        }),
        PARAMS,
      );
    },
    TIMEOUT,
  );

  test(
    "decoding any params never throws",
    () => {
      fc.assert(
        fc.property(arbitraryParams, (params) => {
          normalizeQuery(DEF, CAPABILITIES, decodeQuery(DEF, params));
        }),
        PARAMS,
      );
    },
    TIMEOUT,
  );

  test(
    "a normalized url reads back as itself",
    () => {
      fc.assert(
        fc.property(arbitraryParams, (params) => {
          const once = toUrl(
            normalizeQuery(DEF, CAPABILITIES, decodeQuery(DEF, params)),
          );
          const twice = toUrl(normalizeQuery(DEF, CAPABILITIES, fromUrl(once)));
          expect(twice).toBe(once);
        }),
        PARAMS,
      );
    },
    TIMEOUT,
  );

  test(
    "a repeated parameter or an unknown one decodes to the same query",
    () => {
      const unknownName = text
        .map((name) => `x.${name}`)
        .filter((name) => !KEY_NAMES.includes(name));
      const arbitrary = arbitraryQuery.chain((query) => {
        const pairs = [...encodeQuery(DEF, query)];
        return fc.record({
          query: fc.constant(query),
          pairs: fc.constant(pairs),
          repeat: fc.nat({ max: Math.max(pairs.length - 1, 0) }),
          unknown: fc.tuple(unknownName, arbitraryValue),
        });
      });
      fc.assert(
        fc.property(arbitrary, ({ query, pairs, repeat, unknown }) => {
          const repeated = pairs.length > 0 ? [pairs[repeat]] : [];
          const params = new URLSearchParams([...pairs, ...repeated, unknown]);
          expect(decodeQuery(DEF, params)).toEqual(query);
        }),
        PARAMS,
      );
    },
    TIMEOUT,
  );

  test(
    "the order of the parameters changes only the order of the filters and of the values in one list",
    () => {
      const arbitrary = arbitraryQuery.chain((query) => {
        const pairs = [...encodeQuery(DEF, query)];
        return fc.record({
          query: fc.constant(query),
          shuffled: fc.shuffledSubarray(pairs, { minLength: pairs.length }),
        });
      });
      fc.assert(
        fc.property(arbitrary, ({ query, shuffled }) => {
          const decoded = decodeQuery(DEF, new URLSearchParams(shuffled));
          expect({ ...decoded, filters: [] }).toEqual({
            ...query,
            filters: [],
          });
          expect(listCanonicalFilters(decoded)).toEqual(
            listCanonicalFilters(query),
          );
        }),
        PARAMS,
      );
    },
    TIMEOUT,
  );

  test(
    "the url names a sort exactly when the query's sort is not the default order",
    () => {
      fc.assert(
        fc.property(arbitraryQuery, (query) => {
          expect(encodeQuery(DEF, query).has("sort")).toBe(
            !isDefaultSort(DEF, query.sort),
          );
        }),
        PARAMS,
      );
    },
    TIMEOUT,
  );

  test(
    "whatever the default order, the url omits exactly it and reads every order back whole",
    () => {
      fc.assert(
        fc.property(arbitrarySorts, arbitraryQuery, (defaultSort, query) => {
          const def = { ...DEF, defaultSort };
          const params = encodeQuery(def, query);
          expect(params.has("sort")).toBe(!isDefaultSort(def, query.sort));
          expect(decodeQuery(def, params).sort).toEqual(query.sort);
          expect(defaultQuery(def).sort).toEqual(defaultSort);
        }),
        PARAMS,
      );
    },
    TIMEOUT,
  );
});

function listCanonicalFilters(query: QueryState): string[] {
  return query.filters
    .map((filter) =>
      JSON.stringify(
        "values" in filter
          ? {
              ...filter,
              values: [...filter.values].sort((a, b) =>
                String(a).localeCompare(String(b)),
              ),
            }
          : filter,
      ),
    )
    .sort();
}
