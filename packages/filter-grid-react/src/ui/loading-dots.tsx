"use client";

interface LoadingDotsProps {
  label: string;
  size?: "small";
}

export function LoadingDots({ label, size }: LoadingDotsProps) {
  return (
    <span
      className="fg-loading"
      role="status"
      aria-label={label}
      data-size={size}
    >
      <span className="fg-loading-dot" />
      <span className="fg-loading-dot" />
      <span className="fg-loading-dot" />
    </span>
  );
}
