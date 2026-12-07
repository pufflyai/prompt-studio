import { ScrollArea } from "@pstdio/ui";
import { Badge } from "@pstdio/ui-core/components";
import { Textarea as SdkTextarea } from "@ui-sdk/react/textarea";
import { useState } from "react";
import type { DemoSnippet } from "../demo-settings";

// A local demo editor for a single collection item — supplied by the contributor,
// never the framework. Stands in for a real per-item editor.
export const SnippetEditor = (props: { snippet: DemoSnippet }) => {
  const { snippet } = props;
  const [body, setBody] = useState(snippet.body);

  return (
    <ScrollArea
      contentProps={{
        style: {
          padding: "var(--pstdio-space-lg)",
          display: "flex",
          flexDirection: "column",
          gap: "var(--pstdio-space-md)",
        },
      }}
      style={{ height: "100%", minHeight: 0 }}
    >
      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)" }}>
        <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)" }}>
          <p className="dashboard-label-heading" style={{ fontWeight: 600 }}>
            {snippet.name}
          </p>
          <Badge tone="primary">{snippet.category}</Badge>
        </div>
        <p className="dashboard-text-small" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
          A contributor-owned editor for one collection item — the framework only routed the selection here.
        </p>
      </div>
      <div style={{ maxWidth: "640px" }}>
        <SdkTextarea value={body} onChange={(event) => setBody(event.target.value)} rows={6} />
      </div>
    </ScrollArea>
  );
};
