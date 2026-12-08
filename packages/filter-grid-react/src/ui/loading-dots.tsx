"use client";

interface LoadingDotsProps {
  label: string;
  size?: "small";
}

export function LoadingDots({ label, size }: LoadingDotsProps) {
  return (
    <span
      className="qg-loading"
      role="status"
      aria-label={label}
      data-size={size}
    >
      <span className="qg-loading-dot" />
      <span className="qg-loading-dot" />
      <span className="qg-loading-dot" />
    </span>
  );
}
