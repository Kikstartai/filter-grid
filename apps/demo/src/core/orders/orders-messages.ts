import type { PartialMessages } from "@kikstart/filter-grid/messages";

export const ORDER_MESSAGES: PartialMessages = {
  errors: {
    filter_not_indexed:
      "This grid cannot filter by {label}: no index covers it.",
    sort_not_indexed: "This grid cannot sort by {label}: no index covers it.",
    sort_nullable: "This grid cannot sort by {label}: it may be blank.",
    invalid_limit: "The page size is not a number.",
    not_found: "This grid does not answer that request.",
  },
};
