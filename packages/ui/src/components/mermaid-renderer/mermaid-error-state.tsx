import { ScrollArea } from "@/components/primitives/scroll-area";

interface MermaidErrorStateProps {
  code: string;
  error: string;
}

export const MermaidErrorState = (props: MermaidErrorStateProps) => {
  const { code, error } = props;

  return (
    <div role="alert" className="pstdio-mermaid-error">
      <p className="pstdio-mermaid-error-title">Mermaid parse failed</p>
      <p className="pstdio-mermaid-error-details">{error}</p>
      <ScrollArea
        showHorizontalScrollbar
        showVerticalScrollbar={false}
        contentProps={{ style: { padding: "var(--pstdio-space-md)" } }}
        style={{
          marginBlockStart: "var(--pstdio-space-md)",
          borderRadius: "var(--pstdio-radius-sm, 0.5rem)",
          backgroundColor: "var(--ui-muted)",
        }}
      >
        <pre>{code}</pre>
      </ScrollArea>
    </div>
  );
};
