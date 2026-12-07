import type { ReactNode } from "react";
import { ScrollArea } from "../primitives/scroll-area";
import "./visualization-gallery.css";

export function VisualizationFrame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="visualization-frame">
      <h2>{title}</h2>
      <ScrollArea style={{ flex: 1, minHeight: 0 }}>
        <div className="visualization-examples">{children}</div>
      </ScrollArea>
    </section>
  );
}
