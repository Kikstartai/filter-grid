"use client";

export interface CellInputProps {
  label: string;
  bind: (el: HTMLInputElement) => () => void;
  onBlur: () => void;
}

// The editor is the cell itself: one plain input in the cell's own font, padding and alignment, uncontrolled so a keystroke renders nothing.
export function CellInput({ label, bind, onBlur }: CellInputProps) {
  return (
    <input
      ref={bind}
      className="fg-cell-input"
      type="text"
      data-cell-editor=""
      aria-label={label}
      autoComplete="off"
      autoCorrect="off"
      spellCheck={false}
      onBlur={onBlur}
    />
  );
}
