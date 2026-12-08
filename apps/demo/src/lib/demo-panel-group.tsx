import type { ReactNode } from "react";

interface DemoPanelGroupProps {
  label: string;
  children: ReactNode;
}

export function DemoPanelGroup({ label, children }: DemoPanelGroupProps) {
  return (
    <section className="demo-panel-group" data-panel-group={label}>
      <h3>
        <bdi>{label}</bdi>
      </h3>
      {children}
    </section>
  );
}
