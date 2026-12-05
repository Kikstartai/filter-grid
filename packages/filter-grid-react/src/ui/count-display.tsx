"use client";

import { Button } from "@ui-sdk/react/button";

import {
  formatAverage,
  formatSum,
  getAverage,
  listTotalFields,
  type BaseFieldDef,
  type TotalAvailable,
} from "@kikstart/filter-grid";

import {
  useFilterGridActions,
  useFilterGridMeta,
} from "../provider/filter-grid-context.tsx";
import {
  useCountState,
  useFeatures,
  useFormatGridProblem,
  useRowsRefused,
  useTotalState,
} from "../provider/filter-grid-hooks.ts";
import { formatRows, useCurrency, useLocale, useFormat } from "./messages.tsx";

interface ExactCountButtonProps {
  capped: boolean;
  loading: boolean;
}

function ExactCountButton({ capped, loading }: ExactCountButtonProps) {
  const format = useFormat();
  const { requestExact } = useFilterGridActions();
  if (!capped) {
    return null;
  }
  return (
    <Button data-count-exact disabled={loading} onClick={requestExact}>
      {loading ? format("counting") : format("exact-count")}
    </Button>
  );
}

export function CountDisplay() {
  const refused = useRowsRefused();
  if (!useFeatures().count) {
    return null;
  }
  if (refused) {
    return null;
  }
  return <CountValueText />;
}

function CountValueText() {
  const format = useFormat();
  const { status, result: value } = useCountState();
  if (status === "error") {
    return (
      <div className="qg-count qg-count-error" data-part="count">
        {format("count-unavailable")}
      </div>
    );
  }
  if (!value) {
    return (
      <div className="qg-count qg-muted" data-part="count">
        {format("counting")}
      </div>
    );
  }
  const { count, capped } = value;
  const source = capped ? "capped" : "exact";
  return (
    <div className="qg-count" data-part="count">
      <bdi
        className="qg-count-value"
        data-count={count}
        data-count-source={source}
      >
        {formatRows(format, count, capped)}
      </bdi>
      <bdi className="qg-muted">{format(`count-sources.${source}`)}</bdi>
      <ExactCountButton capped={capped} loading={status === "loading"} />
    </div>
  );
}

export type TotalValue = Pick<TotalAvailable, "sum" | "rows">;

export interface TotalCell {
  field: BaseFieldDef;
  value: TotalValue | null;
  reason?: string | null;
}

interface TotalsProps {
  totals: TotalCell[];
}

export function useTotalCells(): TotalCell[] {
  const { def } = useFilterGridMeta();
  const formatGridProblem = useFormatGridProblem();
  const state = useTotalState();
  const refused = useRowsRefused();
  if (!useFeatures().totals) {
    return [];
  }
  if (refused) {
    return [];
  }
  return listTotalFields(def).map((field): TotalCell => {
    const result = state.result.find((item) => item.field === field.key);
    const unavailable = result && !result.available ? result : null;
    const problem = state.error ?? unavailable;
    return {
      field,
      value: result?.available ? result : null,
      reason: problem ? formatGridProblem(problem) : null,
    };
  });
}

function TotalUnavailable({ reason }: { reason: string }) {
  const format = useFormat();
  return (
    <div className="qg-total" data-part="total" data-total="unavailable">
      <bdi className="qg-total-label">{format("no-total")}</bdi>
      <bdi className="qg-muted" data-total-reason>
        {reason}
      </bdi>
    </div>
  );
}

interface TotalCellProps {
  cell: TotalCell;
}

export function TotalCellValue({ cell }: TotalCellProps) {
  const format = useFormat();
  const locale = useLocale();
  const currency = useCurrency();
  if (!cell.value) {
    return <bdi className="qg-muted">{format("totalling")}</bdi>;
  }
  return (
    <>
      <bdi className="qg-total-value" data-total-sum={cell.value.sum}>
        {formatSum(cell.field, cell.value.sum, locale, currency)}
      </bdi>
      <TotalAverage cell={cell} value={cell.value} />
    </>
  );
}

interface TotalAverageProps {
  cell: TotalCell;
  value: TotalValue;
}

function TotalAverage({ cell, value }: TotalAverageProps) {
  const format = useFormat();
  const locale = useLocale();
  const currency = useCurrency();
  const average = getAverage(value.sum, value.rows);
  if (average === null) {
    return null;
  }
  return (
    <bdi
      className="qg-total-average"
      data-total-average={average}
      title={format("total-average", { label: cell.field.label })}
    >
      {format("average-value", {
        value: formatAverage(cell.field, average, locale, currency),
      })}
    </bdi>
  );
}

export function resolveCellState(cell: TotalCell): string {
  if (cell.reason) {
    return "unavailable";
  }
  return cell.value ? "live" : "loading";
}

function TotalCellBody({ cell }: TotalCellProps) {
  if (cell.reason) {
    return (
      <bdi className="qg-muted" data-total-reason>
        {cell.reason}
      </bdi>
    );
  }
  return <TotalCellValue cell={cell} />;
}

export function TotalCellView({ cell }: TotalCellProps) {
  const format = useFormat();
  return (
    <div
      className="qg-total-cell"
      data-total-field={cell.field.key}
      data-total={resolveCellState(cell)}
    >
      <bdi className="qg-total-label">
        {format("total-sum", { label: cell.field.label })}
      </bdi>
      <TotalCellBody cell={cell} />
    </div>
  );
}

export function resolveTotalsState(totals: TotalCell[]): string {
  if (totals.length > 0 && totals.every((cell) => cell.reason)) {
    return "unavailable";
  }
  return totals.some((cell) => cell.value) ? "live" : "loading";
}

export function listTotalReasons(totals: TotalCell[]): string[] {
  return [...new Set(totals.flatMap((cell) => cell.reason || []))];
}

function NoTotal({ totals }: TotalsProps) {
  const format = useFormat();
  if (resolveTotalsState(totals) !== "unavailable") {
    return null;
  }
  return <bdi className="qg-muted">{format("no-total")}</bdi>;
}

export function TotalCaption({ totals }: TotalsProps) {
  return (
    <>
      <NoTotal totals={totals} />
      {listTotalReasons(totals).map((reason) => (
        <bdi key={reason} className="qg-muted" data-total-reason>
          {reason}
        </bdi>
      ))}
    </>
  );
}

export function TotalFooter() {
  const format = useFormat();
  const totals = useTotalCells();
  if (totals.length === 0) {
    return null;
  }
  const state = resolveTotalsState(totals);
  if (state === "unavailable") {
    return <TotalUnavailable reason={totals[0].reason ?? ""} />;
  }
  if (state === "loading") {
    return (
      <div className="qg-total qg-muted" data-part="total" data-total="loading">
        {format("totalling")}
      </div>
    );
  }
  return (
    <div className="qg-total" data-part="total" data-total={state}>
      {totals.map((cell) => (
        <TotalCellView key={cell.field.key} cell={cell} />
      ))}
    </div>
  );
}
