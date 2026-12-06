import type { PartialMessages } from "@kikstart/filter-grid/messages";

export const ORDER_MESSAGES: PartialMessages = {
  errors: {
    sort_nullable: "This grid cannot sort by {label}: it may be blank.",
    invalid_limit: "The page size is not a number.",
    not_found: "This grid does not answer that request.",
  },
};
