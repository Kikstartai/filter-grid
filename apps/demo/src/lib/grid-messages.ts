import type { PartialMessages } from "@kikstart/filter-grid/messages";

export const GRID_SERVER_ERRORS: NonNullable<PartialMessages["errors"]> = {
  query_timeout: "The query took too long. Narrow the filters and try again.",
  internal: "The query failed.",
  unsupported_character: "This grid cannot search for {character}.",
};

export const GRID_SERVER_MESSAGES: PartialMessages = {
  errors: GRID_SERVER_ERRORS,
};
