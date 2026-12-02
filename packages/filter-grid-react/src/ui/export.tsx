"use client";

import { useState } from "react";

import { CSV_TYPE, toProblem, type Problem } from "@kikstart/filter-grid";

import { ExportButton as BaseExportButton } from "../components/export-button.tsx";
import { useLocale, useMessages } from "../components/messages.tsx";
import { saveTextFile } from "../react/download.ts";
import {
  useFilterGridActions,
  useFilterGridMeta,
} from "../react/filter-grid-context.tsx";
import { formatGridProblem } from "../react/filter-grid-format.ts";
import { useColumns, useFeatures } from "../react/filter-grid-hooks.ts";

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
  const messages = useMessages();
  const locale = useLocale();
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
      error={
        state.problem
          ? formatGridProblem(messages, def, state.problem, locale)
          : null
      }
    />
  );
}
