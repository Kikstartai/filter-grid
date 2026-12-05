import type { FilterGridMessageOverrides } from "@kikstart/filter-grid-react/components";

export const ORDER_MESSAGES: FilterGridMessageOverrides = {
  errors: {
    filter_not_indexed: ({ field }) =>
      `This grid cannot filter by ${field}: no index covers it.`,
    sort_not_indexed: ({ field }) =>
      `This grid cannot sort by ${field}: no index covers it.`,
    sort_nullable: ({ field }) =>
      `This grid cannot sort by ${field}: it may be blank.`,
    invalid_limit: () => "The page size is not a number.",
    not_found: () => "This grid does not answer that request.",
  },
};
