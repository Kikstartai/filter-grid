"use client";

import { useState, type ReactNode } from "react";

import {
  GridView,
  RowList,
  StatusBoard,
  type GridViewProps,
} from "@kikstart/filter-grid-react/ui";

import { CardDefProvider, useCardDef } from "@/lib/demo-card";
import { DemoCardList } from "@/lib/demo-card-list";
import { DemoGrid } from "@/lib/demo-grid";
import { createDemoRowFeatures } from "@/lib/demo-row-features";

import { TASKS_GRID_DEF } from "../tasks-grid-def";
import { TaskCard } from "./task-card";

interface NotedProps {
  note: string;
  children: ReactNode;
}

function Noted({ note, children }: NotedProps) {
  return (
    <div className="demo-layout">
      <output className="grid-note" data-grid-note>
        {note}
      </output>
      {children}
    </div>
  );
}

function useTaskFeatures() {
  const [note, setNote] = useState("");
  return {
    note,
    features: createDemoRowFeatures(useCardDef(), "title", setNote),
  };
}

function TaskList() {
  const { note, features } = useTaskFeatures();
  return (
    <Noted note={note}>
      <RowList
        {...features}
        titleField="title"
        endFields={["status", "priority", "due_at"]}
      />
    </Noted>
  );
}

function TaskCards() {
  const { note, features } = useTaskFeatures();
  return (
    <Noted note={note}>
      <DemoCardList
        {...features}
        titleField="title"
        card={TaskCard}
        maxColumns={2}
      />
    </Noted>
  );
}

function TaskBoard() {
  const { note, features } = useTaskFeatures();
  return (
    <Noted note={note}>
      <StatusBoard {...features} titleField="title" card={TaskCard} />
    </Noted>
  );
}

// The views every grid of tasks shares; each page brings its own table.
export const TASK_VIEWS = {
  list: TaskList,
  cards: TaskCards,
  board: TaskBoard,
} satisfies GridViewProps;

function TaskTable() {
  return <DemoGrid def={TASKS_GRID_DEF} labelField="title" rowNumbers />;
}

export function TasksViewTypes() {
  return (
    <CardDefProvider def={TASKS_GRID_DEF}>
      <GridView {...TASK_VIEWS} table={TaskTable} />
    </CardDefProvider>
  );
}
