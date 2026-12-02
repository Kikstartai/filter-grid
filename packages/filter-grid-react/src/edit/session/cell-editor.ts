import { createInlineEdit, definePrimitive } from "@ui-sdk/core";

interface CellEditorOptions {
  readText: (id: string) => string;
  onCommit: (id: string, text: string) => void;
}

interface CellEditorState {
  editing: string | null;
}

// The one editing session of the grid: UI SDK's inline edit holds the cell being edited, fills and focuses its input, and saves or cancels it.
/** @internal */
export const cellEditor = definePrimitive({
  name: "filter-grid-cell-editor",
  options: { readText: "callback", onCommit: "callback" },
  state: (_options: CellEditorOptions): CellEditorState => ({ editing: null }),
  api: (context) => ({
    edit: createInlineEdit(context, {
      key: "editing",
      value: (id) => context.options().readText(id),
      commit: (id, text) => {
        context.options().onCommit(id, text);
        return true;
      },
    }),
  }),
  slots: (slot) => ({
    root: slot({}),
  }),
});
