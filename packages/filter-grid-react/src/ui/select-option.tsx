"use client";

import { SelectItem, SelectItemIndicator } from "@ui-sdk/react/select";

interface SelectOptionProps {
  value: string;
  label: string;
  disabled?: boolean;
  reason?: string | null;
}

// Keyboard navigation skips a disabled item, so its reason is written in the item where it can be read, not only in a title.
function OptionReason({
  disabled,
  reason,
}: Pick<SelectOptionProps, "disabled" | "reason">) {
  if (!disabled || !reason) {
    return null;
  }
  return (
    <span className="fg-option-reason" data-option-reason>
      <bdi>{reason}</bdi>
    </span>
  );
}

export function SelectOption({
  value,
  label,
  disabled,
  reason,
}: SelectOptionProps) {
  return (
    <SelectItem
      value={value}
      disabled={disabled}
      title={reason ?? undefined}
      data-option={value}
    >
      {label}
      <OptionReason disabled={disabled} reason={reason} />
      <SelectItemIndicator />
    </SelectItem>
  );
}
