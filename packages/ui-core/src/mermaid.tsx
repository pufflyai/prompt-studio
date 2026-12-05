import { useEffect, useId, useRef, useState } from "react";

let renderQueue = Promise.resolve();
export interface MermaidColors {
  background: string;
  surface: string;
  foreground: string;
  border: string;
}

export const MermaidDiagram = ({ source, label, colors }: { source: string; label: string; colors: MermaidColors }) => {
  const id = useId().replaceAll(/[^\w-]/g, "");
  const revision = useRef(0);
  const [result, setResult] = useState<{ image?: string; error?: string }>({});
  const { background, surface, foreground, border } = colors;
  useEffect(() => {
    let cancelled = false;
    const renderId = `pstdio-mermaid-${id}-${++revision.current}`;
    const render = async () => {
      if (cancelled) return;
      try {
        const { default: mermaid } = await import("mermaid");
        if (cancelled) return;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: "base",
          themeVariables: {
            background,
            primaryColor: surface,
            primaryTextColor: foreground,
            primaryBorderColor: border,
            lineColor: foreground,
          },
          suppressErrorRendering: true,
        });
        const { svg } = await mermaid.render(renderId, source);
        if (!cancelled) setResult({ image: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` });
      } catch {
        if (!cancelled) setResult({ error: "Could not render the diagram." });
      }
    };
    renderQueue = renderQueue.then(render);
    return () => {
      cancelled = true;
    };
  }, [source, id, background, surface, foreground, border]);
  if (result.error) return <p role="status">{result.error}</p>;
  return result.image ? <img className="pstdio-mermaid-image" src={result.image} alt={label} /> : null;
};
