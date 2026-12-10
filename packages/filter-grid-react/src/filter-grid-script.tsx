import { FILTER_GRID_SCRIPT } from "@kikstart/filter-grid";

export interface FilterGridScriptProps {
  nonce?: string;
}

// The application places this once in its root layout, so saved layouts and a linked view paint before the grid hydrates.
export function FilterGridScript({ nonce }: FilterGridScriptProps) {
  "use no memo";
  return (
    <script
      nonce={nonce}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: FILTER_GRID_SCRIPT }}
    />
  );
}
