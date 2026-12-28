import { getField, type BaseFieldDef, type BaseGridDef } from "./grid-def.ts";

export interface CardContentOptions {
  titleField?: string;
  badgeField?: string;
  detailFields?: string[];
  detailLimit?: number;
}

export interface CardContent {
  title: BaseFieldDef;
  badge: BaseFieldDef | null;
  details: BaseFieldDef[];
}

// What a row drawn outside the table holds, for a card, a paged card, a board card and a list row alike. A field the def does not have counts as not given.
export function resolveCardContent(
  def: BaseGridDef,
  options: CardContentOptions = {},
): CardContent {
  const { titleField, badgeField, detailFields, detailLimit } = options;
  const visible = def.fields.filter((field) => !field.hidden);
  const find = (key: string | undefined) =>
    key === undefined ? null : getField(def, key);
  const title = find(titleField) ?? visible[0] ?? def.fields[0];
  const badge = find(badgeField);
  const rest = visible.filter((field) => field !== title && field !== badge);
  return {
    title,
    badge,
    details: detailFields
      ? detailFields.flatMap((key) => find(key) ?? [])
      : rest.slice(0, detailLimit),
  };
}
