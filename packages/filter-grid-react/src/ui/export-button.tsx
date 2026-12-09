"use client";

import { useState } from "react";

import { Button } from "@ui-sdk/react/button";

import {
  CSV_TYPE,
  saveTextFile,
  toProblem,
  type Problem,
} from "@kikstart/filter-grid";

import {
  useFilterGridActions,
  useFilterGridMeta,
} from "../provider/filter-grid-context.tsx";
import {
  useColumns,
  useFeatures,
  useFormatGridProblem,
} from "../provider/filter-grid-hooks.ts";
import { DownloadIcon } from "./icons.tsx";
import { useFormat } from "./messages.tsx";

export interface ExportButtonProps {
  fileName?: string;
  columns?: string[];
}

interface ExportState {
  exporting: boolean;
  problem: Problem | null;
}

const IDLE: ExportState = { exporting: false, problem: null };

function ExportError({ problem }: Pick<ExportState, "problem">) {
  const formatGridProblem = useFormatGridProblem();
  if (!problem) {
    return null;
  }
  return (
    <bdi className="fg-export-error" role="alert" data-export-error>
      {formatGridProblem(problem)}
    </bdi>
  );
}

export function ExportButton(props: ExportButtonProps) {
  if (!useFeatures().export) {
    return null;
  }
  return <ExportControl {...props} />;
}

function ExportControl({ fileName, columns }: ExportButtonProps) {
  const format = useFormat();
  const { def } = useFilterGridMeta();
  const { fetchExport } = useFilterGridActions();
  const { layout } = useColumns();
  const [state, setState] = useState(IDLE);
  const run = async () => {
    setState({ exporting: true, problem: null });
    try {
      const text = await fetchExport(
        columns ?? layout.map((column) => column.field.key),
      );
      saveTextFile(fileName ?? `${def.id}.csv`, CSV_TYPE, text);
      setState(IDLE);
    } catch (error) {
      setState({ exporting: false, problem: toProblem(error) });
    }
  };
  return (
    <span className="fg-export" data-part="export">
      <Button
        data-export
        aria-busy={state.exporting || undefined}
        disabled={state.exporting}
        focusableWhenDisabled
        onClick={() => void run()}
      >
        <DownloadIcon />
        <bdi>
          {state.exporting ? format("exporting") : format("export-csv")}
        </bdi>
      </Button>
      <ExportError problem={state.problem} />
    </span>
  );
}
