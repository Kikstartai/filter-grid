import type { PartialMessages } from "@kikstart/filter-grid/messages";

export const ORDER_MESSAGES: PartialMessages = {
  periods: {
    "this-year": "This financial year",
    "last-financial-year": "Last financial year",
    "spring-sale-2026": "Spring sale 2026",
  },
  errors: {
    invalid_limit: "The page size is not a number.",
    not_found: "This grid does not answer that request.",
  },
};
