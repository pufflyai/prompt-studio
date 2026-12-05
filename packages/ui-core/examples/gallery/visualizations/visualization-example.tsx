import { Card } from "@pstdio/ui-core/components";
import type { ReactNode } from "react";

export const VisualizationExample = ({ title, children }: { title: string; children: ReactNode }) => (
  <Card className="pstdio-visualization-example">
    <h3>{title}</h3>
    <div className="pstdio-visualization-plot">{children}</div>
  </Card>
);
