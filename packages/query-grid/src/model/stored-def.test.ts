import { describe, expect, test } from "bun:test";

import type { IndexedGridDef } from "./grid-def.ts";
import { INDEX_RULE_CODES, listIndexProblems } from "./index-rules.ts";
import type { Problem } from "./problems.ts";
import { SORT_MAX } from "./query-state.ts";
import { normalizeStoredGridDef } from "./stored-def.ts";

const FULL_DEF: IndexedGridDef = {
  id: "orders-2026",
  fields: [
    { key: "id", label: "Id", type: "id", hidden: true },
    {
      key: "status",
      label: "Status",
      type: "enum",
      options: [
        { value: "open", label: "Open" },
        { value: "closed", label: "Closed" },
      ],
      render: "badge",
      tones: { open: "info", closed: "success" },
      width: 140,
      pinned: true,
    },
    {
      key: "customer_id",
      label: "Customer",
      type: "text",
      lookup: { labelField: "customer_name" },
    },
    { key: "customer_name", label: "Customer name", type: "text", wrap: true },
    { key: "total", label: "Total", type: "money", currency: "EUR" },
    { key: "quantity", label: "Quantity", type: "integer" },
    { key: "position", label: "Position", type: "decimal" },
    { key: "note", label: "Note", type: "text", nullable: true },
    {
      key: "tags",
      label: "Tags",
      type: "array",
      maxValues: 5,
      render: "list",
      options: [{ value: "rush", label: "Rush" }],
    },
    { key: "created_at", label: "Created", type: "datetime" },
  ],
  defaultSort: [{ field: "created_at", direction: "desc" }],
  aggregateBy: ["status"],
  laneField: "status",
  totalFields: ["total", "quantity"],
  searchFields: ["customer_name", "note"],
  reorderField: "manual_rank",
  indexes: [
    { filter: [], sort: ["created_at"] },
    { filter: ["status"], sort: ["created_at", "total", "quantity"] },
    { text: "customer_name" },
    { array: "tags" },
  ],
};

function stored(change: (def: Record<string, unknown>) => void = () => {}) {
  const def = JSON.parse(JSON.stringify(FULL_DEF)) as Record<string, unknown>;
  change(def);
  return def;
}

function storedWith(change: Record<string, unknown>) {
  return { ...stored(), ...change };
}

function storedField(index: number, change: Record<string, unknown>) {
  return stored((def) => {
    const fields = def.fields as Record<string, unknown>[];
    fields[index] = { ...fields[index], ...change };
  });
}

function listAllowed(): string[] {
  return FULL_DEF.fields.map((field) => field.key);
}

function listProblems(input: unknown): Problem[] {
  const result = normalizeStoredGridDef(input);
  return result.ok ? [] : result.problems;
}

function invalidAt(path: string): Problem {
  return { code: "stored_invalid", params: { path } };
}

function unknownKeyAt(path: string): Problem {
  return { code: "stored_unknown_key", params: { path } };
}

describe("normalizeStoredGridDef", () => {
  test("a full def read back from JSON comes back equal", () => {
    expect(normalizeStoredGridDef(stored())).toEqual({
      ok: true,
      def: FULL_DEF,
    });
  });

  test("the result is a fresh copy the input cannot change afterwards", () => {
    const input = stored();
    const result = normalizeStoredGridDef(input);
    const fields = input.fields as Record<string, unknown>[];
    const indexes = input.indexes as Record<string, unknown>[];
    fields[1].label = "Changed";
    (fields[1].options as unknown[]).pop();
    (fields[1].tones as Record<string, string>).open = "danger";
    (indexes[1].filter as string[]).push("note");
    (input.totalFields as string[]).pop();
    fields.pop();
    input.id = "changed";
    expect(result).toEqual({ ok: true, def: FULL_DEF });
    expect(result.ok && result.def.fields).not.toBe(fields);
  });

  test("an input that is not a plain object is refused at the root", () => {
    for (const input of [null, [], "x", 42, undefined, true, new Date(0)]) {
      expect(normalizeStoredGridDef(input)).toEqual({
        ok: false,
        problems: [invalidAt("")],
      });
    }
  });

  test("an input that throws while it is read is refused and never throws", () => {
    const input = stored();
    Object.defineProperty(input, "id", {
      enumerable: true,
      get() {
        throw new Error("trap");
      },
    });
    expect(listProblems(input)).toEqual([invalidAt("")]);
  });

  test("an absent optional key stays absent and indexes default to none", () => {
    const result = normalizeStoredGridDef({
      id: "small",
      fields: [{ key: "id", label: "Id", type: "id" }],
      defaultSort: [{ field: "id", direction: "asc" }],
    });
    expect(result).toEqual({
      ok: true,
      def: {
        id: "small",
        fields: [{ key: "id", label: "Id", type: "id" }],
        defaultSort: [{ field: "id", direction: "asc" }],
        indexes: [],
      },
    });
    expect(result.ok && Object.keys(result.def)).toEqual([
      "id",
      "fields",
      "defaultSort",
      "indexes",
    ]);
    expect(result.ok && Object.keys(result.def.fields[0])).toEqual([
      "key",
      "label",
      "type",
    ]);
  });

  test("an unknown key is refused at the root, a field, an option and an index", () => {
    const input = stored((def) => {
      def.extra = 1;
      const fields = def.fields as Record<string, unknown>[];
      fields[0].cell = "x";
      (fields[1].options as Record<string, unknown>[])[0].color = "red";
      (def.indexes as Record<string, unknown>[])[0].where = "x";
      (def.defaultSort as Record<string, unknown>[])[0].nulls = "last";
      (fields[2].lookup as Record<string, unknown>).table = "customers";
    });
    expect(listProblems(input)).toEqual([
      unknownKeyAt("extra"),
      unknownKeyAt("fields.0.cell"),
      unknownKeyAt("fields.1.options.0.color"),
      unknownKeyAt("fields.2.lookup.table"),
      unknownKeyAt("defaultSort.0.nulls"),
      unknownKeyAt("indexes.0.where"),
    ]);
  });

  test("storage names are the host's: table and aggregateTable are refused", () => {
    const input = stored((def) => {
      def.table = "orders";
      def.aggregateTable = "order_counts";
    });
    expect(listProblems(input)).toEqual([
      unknownKeyAt("table"),
      unknownKeyAt("aggregateTable"),
    ]);
  });

  test("a __proto__ or constructor key is refused and never copied", () => {
    const input = stored() as Record<string, unknown>;
    const polluted = JSON.parse(
      '{"__proto__": {"polluted": true}, "constructor": {"prototype": {}}}',
    ) as Record<string, unknown>;
    const fields = input.fields as Record<string, unknown>[];
    fields[0] = { ...fields[0], ...polluted };
    const root = { ...input, ...polluted };
    expect(Object.hasOwn(root, "__proto__")).toBe(true);
    expect(listProblems(root)).toEqual([
      unknownKeyAt("__proto__"),
      unknownKeyAt("constructor"),
      unknownKeyAt("fields.0.__proto__"),
      unknownKeyAt("fields.0.constructor"),
    ]);
    expect(Object.hasOwn(Object.prototype, "polluted")).toBe(false);
  });

  test("a field key that names a prototype member is refused", () => {
    for (const key of ["__proto__", "constructor", "prototype"]) {
      expect(listProblems(storedField(2, { key }))).toEqual([
        invalidAt("fields.2.key"),
      ]);
    }
  });

  test("a field that is not an object is invalid", () => {
    const input = stored((def) => {
      (def.fields as unknown[]).push("x", null, []);
    });
    expect(listProblems(input)).toEqual([
      invalidAt("fields.10"),
      invalidAt("fields.11"),
      invalidAt("fields.12"),
    ]);
  });

  test("a tone keyed by a prototype member is refused", () => {
    const tones = JSON.parse(
      '{"open": "info", "__proto__": "danger", "constructor": "danger"}',
    ) as unknown;
    expect(listProblems(storedField(1, { tones }))).toEqual([
      invalidAt("fields.1.tones.__proto__"),
      invalidAt("fields.1.tones.constructor"),
    ]);
  });

  test("a value of the wrong type, empty, out of range or off its pattern is invalid", () => {
    const cases: [Record<string, unknown>, string][] = [
      [storedWith({ id: "" }), "id"],
      [storedWith({ id: "has space" }), "id"],
      [storedWith({ id: "x".repeat(101) }), "id"],
      [storedWith({ id: 7 }), "id"],
      [storedWith({ fields: {} }), "fields"],
      [storedWith({ fields: [] }), "fields"],
      [storedWith({ defaultSort: undefined }), "defaultSort"],
      [storedWith({ defaultSort: "id" }), "defaultSort"],
      [storedWith({ indexes: {} }), "indexes"],
      [storedWith({ searchFields: "note" }), "searchFields"],
      [storedWith({ totalFields: [7] }), "totalFields.0"],
      [storedWith({ aggregateBy: null }), "aggregateBy"],
      [storedWith({ reorderField: 7 }), "reorderField"],
      [storedField(2, { key: "Customer" }), "fields.2.key"],
      [storedField(2, { key: "c".repeat(64) }), "fields.2.key"],
      [storedField(2, { key: undefined }), "fields.2.key"],
      [storedField(7, { label: "" }), "fields.7.label"],
      [storedField(7, { label: "x".repeat(201) }), "fields.7.label"],
      [storedField(7, { type: "json" }), "fields.7.type"],
      [storedField(7, { nullable: "yes" }), "fields.7.nullable"],
      [storedField(7, { pinned: 1 }), "fields.7.pinned"],
      [storedField(7, { hidden: null }), "fields.7.hidden"],
      [storedField(7, { wrap: "no" }), "fields.7.wrap"],
      [storedField(7, { maxValues: 0 }), "fields.7.maxValues"],
      [storedField(7, { maxValues: 1.5 }), "fields.7.maxValues"],
      [storedField(7, { maxValues: 101 }), "fields.7.maxValues"],
      [storedField(7, { width: 19 }), "fields.7.width"],
      [storedField(7, { width: 2001 }), "fields.7.width"],
      [storedField(7, { width: "120" }), "fields.7.width"],
      [storedField(7, { render: "chip" }), "fields.7.render"],
      [storedField(7, { tones: [] }), "fields.7.tones"],
      [storedField(7, { tones: { a: "loud" } }), "fields.7.tones.a"],
      [storedField(7, { options: "open" }), "fields.7.options"],
      [storedField(7, { options: ["open"] }), "fields.7.options.0"],
      [
        storedField(7, { options: [{ value: "", label: "Open" }] }),
        "fields.7.options.0.value",
      ],
      [
        storedField(7, { options: [{ value: "open" }] }),
        "fields.7.options.0.label",
      ],
      [storedField(7, { lookup: "customer_name" }), "fields.7.lookup"],
      [storedField(7, { lookup: {} }), "fields.7.lookup.labelField"],
      [storedField(4, { currency: "EURO" }), "fields.4.currency"],
      [storedField(4, { currency: 978 }), "fields.4.currency"],
    ];
    for (const [input, path] of cases) {
      expect(listProblems(input)).toEqual([invalidAt(path)]);
    }
  });

  test("a width that is not finite is invalid", () => {
    for (const width of [Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(listProblems(storedField(7, { width }))).toEqual([
        invalidAt("fields.7.width"),
      ]);
    }
  });

  test("a sort needs a declared field and a known direction", () => {
    expect(
      listProblems(
        storedWith({ defaultSort: [{ field: "note", direction: "up" }] }),
      ),
    ).toEqual([invalidAt("defaultSort.0.direction")]);
    expect(
      listProblems(
        storedWith({ defaultSort: [{ field: "gone", direction: "asc" }] }),
      ),
    ).toEqual([
      {
        code: "stored_unknown_field",
        params: { path: "defaultSort.0.field", field: "gone" },
      },
    ]);
  });

  test("a default sort is a list of one to three distinct fields", () => {
    const note = { field: "note", direction: "asc" };
    const name = { field: "customer_name", direction: "desc" };
    expect(
      normalizeStoredGridDef(storedWith({ defaultSort: [name, note] })),
    ).toMatchObject({ ok: true, def: { defaultSort: [name, note] } });
    expect(listProblems(storedWith({ defaultSort: [] }))).toEqual([
      invalidAt("defaultSort"),
    ]);
    expect(listProblems(storedWith({ defaultSort: name }))).toEqual([
      invalidAt("defaultSort"),
    ]);
    expect(
      listProblems(storedWith({ defaultSort: [name, note, name, note] })),
    ).toEqual([
      { code: "stored_too_many", params: { path: "defaultSort", max: 3 } },
    ]);
    expect(
      listProblems(
        storedWith({
          defaultSort: [name, { field: "customer_name", direction: "asc" }],
        }),
      ),
    ).toEqual([
      {
        code: "stored_duplicate",
        params: { path: "defaultSort.1", value: "customer_name" },
      },
    ]);
  });

  test("a currency on a field that is not money is invalid", () => {
    expect(listProblems(storedField(5, { currency: "EUR" }))).toEqual([
      invalidAt("fields.5.currency"),
    ]);
  });

  test("an enum without options is invalid", () => {
    expect(
      listProblems(
        stored((def) => {
          delete def.aggregateBy;
          delete def.laneField;
          (def.fields as Record<string, unknown>[])[1] = {
            key: "status",
            label: "Status",
            type: "enum",
          };
        }),
      ),
    ).toEqual([invalidAt("fields.1.options")]);
  });

  test("a def with no id field is refused", () => {
    expect(
      listProblems({
        id: "small",
        fields: [{ key: "name", label: "Name", type: "text" }],
        defaultSort: [{ field: "name", direction: "asc" }],
      }),
    ).toEqual([
      { code: "stored_unknown_field", params: { path: "fields", field: "id" } },
    ]);
  });

  test("a reference to a field the def does not declare is refused", () => {
    const input = stored((def) => {
      const fields = def.fields as Record<string, unknown>[];
      fields[2].lookup = { labelField: "gone_a" };
      def.aggregateBy = ["gone_b"];
      def.totalFields = ["total", "gone_c"];
      def.searchFields = ["gone_d"];
      def.indexes = [
        { filter: ["gone_f"], sort: ["gone_g", "gone_h"] },
        { text: "gone_i" },
        { array: "gone_j" },
      ];
    });
    expect(
      listProblems(input).map((problem) => [
        problem.code,
        problem.params.path,
        problem.params.field,
      ]),
    ).toEqual([
      ["stored_unknown_field", "fields.2.lookup.labelField", "gone_a"],
      ["stored_unknown_field", "aggregateBy.0", "gone_b"],
      ["stored_unknown_field", "totalFields.1", "gone_c"],
      ["stored_unknown_field", "searchFields.0", "gone_d"],
      ["stored_unknown_field", "indexes.0.filter.0", "gone_f"],
      ["stored_unknown_field", "indexes.0.sort.0", "gone_g"],
      ["stored_unknown_field", "indexes.0.sort.1", "gone_h"],
      ["stored_unknown_field", "indexes.1.text", "gone_i"],
      ["stored_unknown_field", "indexes.2.array", "gone_j"],
    ]);
  });

  test("a def whose fields cannot be read reports no reference to them", () => {
    expect(listProblems(storedWith({ fields: "x", reorderField: 7 }))).toEqual([
      invalidAt("fields"),
      invalidAt("reorderField"),
    ]);
  });

  test("an aggregate, a lane and a total must suit the field they name", () => {
    expect(
      listProblems(storedWith({ aggregateBy: ["status", "note"] })),
    ).toEqual([invalidAt("aggregateBy.1")]);
    expect(listProblems(storedWith({ laneField: "note" }))).toEqual([
      invalidAt("laneField"),
    ]);
    expect(
      listProblems(storedWith({ totalFields: ["total", "position"] })),
    ).toEqual([invalidAt("totalFields.1")]);
    expect(listProblems(storedField(5, { nullable: true }))).toEqual([
      invalidAt("totalFields.1"),
    ]);
  });

  test("the reorder column is no field: a sort may name it, nothing else may", () => {
    const result = normalizeStoredGridDef(
      storedWith({
        defaultSort: [{ field: "manual_rank", direction: "asc" }],
        indexes: [{ filter: ["status"], sort: ["manual_rank"] }],
      }),
    );
    expect(result.ok && result.def.reorderField).toBe("manual_rank");
    expect(listProblems(storedWith({ reorderField: "total" }))).toEqual([
      {
        code: "stored_duplicate",
        params: { path: "reorderField", value: "total" },
      },
    ]);
    expect(listProblems(storedWith({ reorderField: "Bad Key" }))).toEqual([
      invalidAt("reorderField"),
    ]);
    expect(
      listProblems(storedWith({ totalFields: ["total", "manual_rank"] })),
    ).toEqual([
      {
        code: "stored_unknown_field",
        params: { path: "totalFields.1", field: "manual_rank" },
      },
    ]);
    expect(normalizeStoredGridDef(stored(), { fields: listAllowed() }).ok).toBe(
      false,
    );
  });

  test("a repeated key, option, total, search column or sort column is a duplicate", () => {
    const input = stored((def) => {
      const fields = def.fields as Record<string, unknown>[];
      fields.push({ key: "note", label: "Note again", type: "text" });
      (fields[1].options as unknown[]).push({ value: "open", label: "Open 2" });
      def.totalFields = ["total", "total"];
      def.searchFields = ["note", "note"];
      def.indexes = [
        {
          filter: ["status", "status"],
          sort: ["created_at", "total", "total"],
        },
      ];
    });
    expect(listProblems(input)).toEqual([
      {
        code: "stored_duplicate",
        params: { path: "fields.1.options.2.value", value: "open" },
      },
      {
        code: "stored_duplicate",
        params: { path: "fields.10.key", value: "note" },
      },
      {
        code: "stored_duplicate",
        params: { path: "totalFields.1", value: "total" },
      },
      {
        code: "stored_duplicate",
        params: { path: "searchFields.1", value: "note" },
      },
      {
        code: "stored_duplicate",
        params: { path: "indexes.0.sort.2", value: "total" },
      },
    ]);
  });

  test("a list over its cap is refused with the cap", () => {
    const many = (count: number, value: unknown) =>
      Array.from({ length: count }, () => value);
    const cases: [Record<string, unknown>, string, number][] = [
      [storedWith({ fields: many(201, {}) }), "fields", 200],
      [storedWith({ totalFields: many(21, "total") }), "totalFields", 20],
      [storedWith({ searchFields: many(21, "note") }), "searchFields", 20],
      [storedWith({ indexes: many(101, {}) }), "indexes", 100],
      [storedField(7, { options: many(501, {}) }), "fields.7.options", 500],
      [
        storedField(7, {
          tones: Object.fromEntries(
            many(501, "info").map((tone, index) => [`tone_${index}`, tone]),
          ),
        }),
        "fields.7.tones",
        500,
      ],
    ];
    for (const [input, path, max] of cases) {
      expect(listProblems(input)).toEqual([
        { code: "stored_too_many", params: { path, max } },
      ]);
    }
  });

  test("an index pages by at most the sort maximum", () => {
    const sort = Array.from({ length: SORT_MAX + 1 }, () => "total");
    const input = storedWith({ indexes: [{ filter: [], sort }] });
    expect(listProblems(input)).toEqual([
      {
        code: "stored_too_many",
        params: { path: "indexes.0.sort", max: SORT_MAX },
      },
    ]);
  });

  test("an index is { filter, sort }, { text } or { array }, and the old keys are unknown", () => {
    const input = stored((def) => {
      def.indexes = [
        "x",
        { sort: ["created_at"] },
        { filter: [] },
        { filter: [7], sort: "created_at" },
        {
          filter: [],
          sort: ["created_at"],
          range: true,
          multi: true,
          blank: ["note"],
        },
        { equals: [], sort: ["created_at"] },
        { text: 7 },
        { array: "tags", sort: ["created_at"] },
      ];
    });
    expect(listProblems(input)).toEqual([
      invalidAt("indexes.0"),
      invalidAt("indexes.1.filter"),
      invalidAt("indexes.2.sort"),
      invalidAt("indexes.3.filter.0"),
      invalidAt("indexes.3.sort"),
      unknownKeyAt("indexes.4.range"),
      unknownKeyAt("indexes.4.multi"),
      unknownKeyAt("indexes.4.blank"),
      unknownKeyAt("indexes.5.equals"),
      invalidAt("indexes.5.filter"),
      invalidAt("indexes.6.text"),
      unknownKeyAt("indexes.7.sort"),
    ]);
  });

  test("the old textIndexes and arrayIndexes root keys are unknown", () => {
    expect(
      listProblems(
        storedWith({ textIndexes: ["customer_name"], arrayIndexes: ["tags"] }),
      ),
    ).toEqual([unknownKeyAt("textIndexes"), unknownKeyAt("arrayIndexes")]);
  });

  test("every problem is collected, up to fifty", () => {
    const few = storedWith({ id: "", extra: 1, key: "gone" });
    expect(listProblems(few).map((problem) => problem.code)).toEqual([
      "stored_unknown_key",
      "stored_invalid",
      "stored_unknown_field",
    ]);
    const many = stored((def) => {
      for (let index = 0; index < 80; index += 1) {
        def[`extra_${index}`] = index;
      }
    });
    const problems = listProblems(many);
    expect(problems).toHaveLength(50);
    expect(problems[49]).toEqual(unknownKeyAt("extra_49"));
  });
});

describe("a stored def that reads cleanly must also suit its indexes", () => {
  function indexProblem(code: string, params: Record<string, string>): Problem {
    return { code, params };
  }

  test("a nullable field is not a keyset sort, in any position", () => {
    expect(
      listProblems(storedWith({ indexes: [{ filter: [], sort: ["note"] }] })),
    ).toEqual([
      indexProblem("index_nullable_sort", {
        path: "indexes.0.sort.0",
        field: "note",
      }),
    ]);
    expect(
      listProblems(
        storedWith({ indexes: [{ filter: [], sort: ["created_at", "note"] }] }),
      ),
    ).toEqual([
      indexProblem("index_nullable_sort", {
        path: "indexes.0.sort.1",
        field: "note",
      }),
    ]);
  });

  test("a text sort is a valid order and needs no flag", () => {
    expect(
      listProblems(
        storedWith({ indexes: [{ filter: [], sort: ["customer_name"] }] }),
      ),
    ).toEqual([]);
  });

  test("an index has at least one sort column", () => {
    expect(
      listProblems(storedWith({ indexes: [{ filter: ["status"], sort: [] }] })),
    ).toEqual([indexProblem("index_no_sort", { path: "indexes.0.sort" })]);
  });

  test("a sort column is not also a filter column", () => {
    expect(
      listProblems(
        storedWith({ indexes: [{ filter: ["status"], sort: ["status"] }] }),
      ),
    ).toEqual([
      indexProblem("index_sort_is_filter", {
        path: "indexes.0.sort.0",
        field: "status",
      }),
    ]);
    expect(
      listProblems(
        storedWith({
          indexes: [{ filter: ["status"], sort: ["created_at", "status"] }],
        }),
      ),
    ).toEqual([
      indexProblem("index_sort_is_filter", {
        path: "indexes.0.sort.1",
        field: "status",
      }),
    ]);
  });

  test("an array is neither a sort nor a filter column", () => {
    expect(
      listProblems(storedWith({ indexes: [{ filter: [], sort: ["tags"] }] })),
    ).toEqual([
      indexProblem("index_array_sort", {
        path: "indexes.0.sort.0",
        field: "tags",
      }),
    ]);
    expect(
      listProblems(
        storedWith({ indexes: [{ filter: ["tags"], sort: ["created_at"] }] }),
      ),
    ).toEqual([
      indexProblem("index_array_filter", {
        path: "indexes.0.filter.0",
        field: "tags",
      }),
    ]);
  });

  test("the key inside a sort repeats what every index already ends with", () => {
    expect(
      listProblems(
        storedWith({ indexes: [{ filter: [], sort: ["created_at", "id"] }] }),
      ),
    ).toEqual([
      indexProblem("index_sort_repeats", {
        path: "indexes.0.sort.1",
        field: "id",
      }),
    ]);
  });

  test("a repeated filter column is a duplicate", () => {
    expect(
      listProblems(
        storedWith({
          indexes: [{ filter: ["status", "status"], sort: ["created_at"] }],
        }),
      ),
    ).toEqual([
      indexProblem("index_duplicate", {
        path: "indexes.0.filter.1",
        value: "status",
      }),
    ]);
  });

  test("the same index declared twice is a duplicate, whatever the order of its filter", () => {
    expect(
      listProblems(
        storedWith({
          indexes: [
            { filter: ["status", "customer_id"], sort: ["created_at"] },
            { filter: ["customer_id", "status"], sort: ["created_at"] },
          ],
        }),
      ),
    ).toEqual([
      indexProblem("index_duplicate", {
        path: "indexes.1",
        value: "customer_id+status|created_at",
      }),
    ]);
    expect(
      listProblems(
        storedWith({ indexes: [{ text: "note" }, { text: "note" }] }),
      ),
    ).toEqual([
      indexProblem("index_duplicate", {
        path: "indexes.1",
        value: "text:note",
      }),
    ]);
  });

  test("a text index names a text field without options, an array index an array", () => {
    expect(listProblems(storedWith({ indexes: [{ text: "status" }] }))).toEqual(
      [
        indexProblem("index_not_text", {
          path: "indexes.0.text",
          field: "status",
        }),
      ],
    );
    expect(listProblems(storedWith({ indexes: [{ array: "note" }] }))).toEqual([
      indexProblem("index_not_array", {
        path: "indexes.0.array",
        field: "note",
      }),
    ]);
  });

  test("an unknown field and an order past the sort maximum are refused by the rules alone", () => {
    expect(
      listIndexProblems({
        ...FULL_DEF,
        indexes: [
          {
            filter: ["gone"],
            sort: ["created_at", "total", "quantity", "position"],
          },
        ],
      }),
    ).toEqual([
      {
        code: "index_order_too_long",
        params: { path: "indexes.0.sort", max: SORT_MAX },
      },
      {
        code: "index_unknown_field",
        params: { path: "indexes.0.filter.0", field: "gone" },
      },
    ]);
  });

  test("the rules report these codes and no other", () => {
    expect([...INDEX_RULE_CODES]).toEqual([
      "index_unknown_field",
      "index_duplicate",
      "index_nullable_sort",
      "index_no_sort",
      "index_sort_is_filter",
      "index_array_sort",
      "index_array_filter",
      "index_sort_repeats",
      "index_order_too_long",
      "index_not_text",
      "index_not_array",
      "default_sort_empty",
      "default_sort_mixed_direction",
      "default_sort_no_index",
    ]);
  });

  test("index problems are capped at fifty too", () => {
    const indexes = Array.from({ length: 60 }, () => ({
      filter: [],
      sort: ["note"],
    }));
    expect(listProblems(storedWith({ indexes }))).toHaveLength(50);
  });
});

describe("a host limits the fields a stored def may name", () => {
  test("a field outside the list is an unknown field, and the def is refused", () => {
    const allowed = [...listAllowed(), "manual_rank"];
    expect(normalizeStoredGridDef(FULL_DEF, { fields: allowed }).ok).toBe(true);
    const result = normalizeStoredGridDef(FULL_DEF, {
      fields: allowed.filter((key) => key !== "note"),
    });
    expect(result.ok).toBe(false);
    expect(result.ok ? [] : result.problems).toContainEqual({
      code: "stored_unknown_field",
      params: { path: "fields.7.key", field: "note" },
    });
  });
});
