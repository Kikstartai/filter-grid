import {
  isValidFieldValue,
  type FieldOption,
  type OptionSearch,
} from "@kikstart/filter-grid";

import { getSqlExecutor } from "@/lib/pg-executor";
import { createGridHandler } from "@/server/grid/grid-handler";
import {
  escapeLike,
  QueryRejected,
  type SqlQuery,
} from "@/server/grid/sql-builder";

import { ORDERS_API, ORDERS_GRID_DEF } from "./orders-grid-def";
import { changeOrderStatus, moveOrderRank } from "./orders-moves";
import { ORDERS_SERVER_DEF } from "./orders-server-def";

export const ORDER_EDITABLE_FIELDS = ["note"];

const executeSql = getSqlExecutor(ORDERS_SERVER_DEF.statementTimeoutMs);

const CUSTOMER_FIELD = "customer_id";
const OPTION_LIMIT = 20;
const OPTION_QUERY_MAX = 80;
const OPTION_SELECT =
  "SELECT c.id AS value, c.name || ' #' || c.seq AS label FROM customers c";

async function listOrderOptions(
  field: string,
  search: OptionSearch,
  signal: AbortSignal,
): Promise<FieldOption[]> {
  if (field !== CUSTOMER_FIELD) {
    throw new QueryRejected("invalid_value", "no_option_lookup", { field });
  }
  return executeSql<FieldOption>(resolveOptionSql(field, search), signal);
}

function resolveOptionSql(field: string, search: OptionSearch): SqlQuery {
  if (search.value !== undefined) {
    if (!isValidFieldValue(ORDERS_GRID_DEF, CUSTOMER_FIELD, search.value)) {
      throw new QueryRejected("invalid_value", "invalid_value", { field });
    }
    return {
      text: `${OPTION_SELECT} WHERE c.id = $1::uuid`,
      values: [search.value],
    };
  }
  const text = (search.query ?? "").trim().slice(0, OPTION_QUERY_MAX);
  if (text.length < 2) {
    return {
      text: `${OPTION_SELECT} ORDER BY c.seq LIMIT ${OPTION_LIMIT}`,
      values: [],
    };
  }
  return {
    text: `${OPTION_SELECT} WHERE c.name ILIKE $1 ORDER BY c.seq LIMIT ${OPTION_LIMIT}`,
    values: [`%${escapeLike(text)}%`],
  };
}

async function listStatusTransitions(
  signal: AbortSignal,
): Promise<[string, string][]> {
  const rows = await executeSql<{ from_code: string; to_code: string }>(
    {
      text: "SELECT from_code, to_code FROM order_status_transitions ORDER BY from_code, to_code",
      values: [],
    },
    signal,
  );
  return rows.map((row) => [row.from_code, row.to_code]);
}

export const handleOrdersRequest = createGridHandler({
  def: ORDERS_SERVER_DEF,
  execute: executeSql,
  basePath: ORDERS_API,
  options: listOrderOptions,
  moves: {
    transitions: listStatusTransitions,
    change: (id, to) => changeOrderStatus(executeSql, id, to),
    reorder: (move) => moveOrderRank(executeSql, move),
  },
  edit: { fields: ORDER_EDITABLE_FIELDS },
});
