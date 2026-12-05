"use client";

import { useState } from "react";

import { CSV_TYPE, toProblem, type Problem } from "@kikstart/filter-grid";

import { ExportButton as BaseExportButton } from "../components/export-button.tsx";
import { saveTextFile } from "@kikstart/filter-grid";
import {
  useFilterGridActions,
  useFilterGridMeta,
} from "../provider/filter-grid-context.tsx";
import { useFormatGridProblem } from "../provider/filter-grid-hooks.ts";
import { useColumns, useFeatures } from "../provider/filter-grid-hooks.ts";

export interface ExportButtonProps {
  fileName?: string;
  columns?: string[];
}

interface ExportState {
  exporting: boolean;
  problem: Problem | null;
}

const IDLE: ExportState = { exporting: false, problem: null };

export function ExportButton(props: ExportButtonProps) {
  if (!useFeatures().export) {
    return null;
  }
  return <BoundExportButton {...props} />;
}

function BoundExportButton({ fileName, columns }: ExportButtonProps) {
  const { def } = useFilterGridMeta();
  const formatGridProblem = useFormatGridProblem();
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
    <BaseExportButton
      onExport={() => void run()}
      exporting={state.exporting}
      error={state.problem ? formatGridProblem(state.problem) : null}
    />
  );
}
