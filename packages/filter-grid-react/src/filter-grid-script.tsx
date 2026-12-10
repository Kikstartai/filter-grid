import { FILTER_GRID_SCRIPT } from "@kikstart/filter-grid";

export interface FilterGridScriptProps {
  nonce?: string;
}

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
