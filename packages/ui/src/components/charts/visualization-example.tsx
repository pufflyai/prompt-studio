import type { ReactNode } from "react";
import { SimpleCard, SimpleCardBody } from "../primitives/simple-card";
export function VisualizationExample({ title, children }: { title: string; children: ReactNode }) {
  return (
    <SimpleCard>
      <SimpleCardBody>
        <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
          <h3 className="visualization-example-title">{title}</h3>
          <div style={{ height: "20rem", minWidth: 0 }}>{children}</div>
        </div>
      </SimpleCardBody>
    </SimpleCard>
  );
}
