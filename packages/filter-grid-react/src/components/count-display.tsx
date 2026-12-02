"use client";

import { Button } from "@ui-sdk/react/button";

import {
  formatAverage,
  formatSum,
  getAverage,
  type BaseFieldDef,
  type CountResult,
  type TotalAvailable,
} from "@kikstart/filter-grid";

import type { LoadStatus } from "./fields.ts";
import {
  formatRows,
  useCurrency,
  useLocale,
  useMessages,
} from "./messages.tsx";

export type CountValue = CountResult;

export interface CountDisplayProps {
  status: LoadStatus;
  value: CountValue | null;
  onRequestExact?: () => void;
  exactReason?: string | null;
}

interface ExactCountButtonProps {
  capped: boolean;
  loading: boolean;
  reason: string | null;
  onRequestExact?: () => void;
}

function ExactCountButton({
  capped,
  loading,
  reason,
  onRequestExact,
}: ExactCountButtonProps) {
  const messages = useMessages();
  if (!capped || !onRequestExact) {
    return null;
  }
  return (
    <Button
      data-count-exact
      disabled={loading || reason !== null}
      focusableWhenDisabled={reason !== null}
      aria-description={reason ?? undefined}
      title={reason ?? undefined}
      onClick={onRequestExact}
    >
      {loading ? messages.counting : messages.exactCount}
    </Button>
  );
}

export function CountDisplay({
  status,
  value,
  onRequestExact,
  exactReason = null,
}: CountDisplayProps) {
  const messages = useMessages();
  const locale = useLocale();
  if (status === "error") {
    return (
      <div className="qg-count qg-count-error" data-part="count">
        {messages.countUnavailable}
      </div>
    );
  }
  if (!value) {
    return (
      <div className="qg-count qg-muted" data-part="count">
        {messages.counting}
      </div>
    );
  }
  const { count, capped, source } = value;
  const underCap = source === "capped" && !capped;
  return (
    <div className="qg-count" data-part="count">
      <bdi
        className="qg-count-value"
        data-count={count}
        data-count-source={source}
      >
        {formatRows(messages, count, locale, capped)}
      </bdi>
      <bdi className="qg-muted">
        {messages.countSources[underCap ? "underCap" : source]}
      </bdi>
      <ExactCountButton
        capped={capped}
        loading={status === "loading"}
        reason={exactReason}
        onRequestExact={onRequestExact}
      />
    </div>
  );
}

export type TotalValue = Pick<TotalAvailable, "sum" | "rows" | "source">;

export interface TotalCell {
  field: BaseFieldDef;
  value: TotalValue | null;
  reason?: string | null;
}

export interface TotalFooterProps {
  totals: TotalCell[];
}

function TotalUnavailable({ reason }: { reason: string }) {
  const messages = useMessages();
  return (
    <div className="qg-total" data-part="total" data-total="unavailable">
      <bdi className="qg-total-label">{messages.noTotal}</bdi>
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
  const messages = useMessages();
  const locale = useLocale();
  const currency = useCurrency();
  if (!cell.value) {
    return <bdi className="qg-muted">{messages.totalling}</bdi>;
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
  const messages = useMessages();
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
      title={messages.totalAverage({ label: cell.field.label })}
    >
      {messages.averageValue({
        value: formatAverage(cell.field, average, locale, currency),
      })}
    </bdi>
  );
}

export function resolveCellState(cell: TotalCell): string {
  if (cell.reason) {
    return "unavailable";
  }
  return cell.value?.source ?? "loading";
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
  const messages = useMessages();
  return (
    <div
      className="qg-total-cell"
      data-total-field={cell.field.key}
      data-total={resolveCellState(cell)}
    >
      <bdi className="qg-total-label">
        {messages.totalSum({ label: cell.field.label })}
      </bdi>
      <TotalCellBody cell={cell} />
    </div>
  );
}

export function resolveTotalsState(totals: TotalCell[]): string {
  if (totals.length > 0 && totals.every((cell) => cell.reason)) {
    return "unavailable";
  }
  return totals.find((cell) => cell.value)?.value?.source ?? "loading";
}

export function listTotalReasons(totals: TotalCell[]): string[] {
  return [...new Set(totals.flatMap((cell) => cell.reason || []))];
}

function NoTotal({ totals }: TotalFooterProps) {
  const messages = useMessages();
  if (resolveTotalsState(totals) !== "unavailable") {
    return null;
  }
  return <bdi className="qg-muted">{messages.noTotal}</bdi>;
}

export function TotalCaption({ totals }: TotalFooterProps) {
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

export function TotalFooter({ totals }: TotalFooterProps) {
  const messages = useMessages();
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
        {messages.totalling}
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
