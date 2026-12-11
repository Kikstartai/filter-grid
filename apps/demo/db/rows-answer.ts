import type {
  GroupLevel,
  RowsResult,
  RowsPage,
  Summary,
  TotalResult,
} from "@kikstart/filter-grid";

export function toRowsPage(answer: RowsResult): RowsPage {
  if ("groups" in answer) {
    throw new Error("expected a page of rows, got a group level");
  }
  return answer;
}

export function toGroupLevel(answer: RowsResult): GroupLevel {
  if (!("groups" in answer)) {
    throw new Error("expected a group level, got a page of rows");
  }
  return answer;
}

export function toCount(answer: Summary): number {
  if (answer.count === undefined) {
    throw new Error("expected a count");
  }
  return answer.count;
}

export function toTotals(answer: Summary): TotalResult[] {
  if (answer.totals === undefined) {
    throw new Error("expected totals");
  }
  return answer.totals;
}
