/** @jsxImportSource @emotion/react */
import type { CanvasTheme } from "@pstdio/canvas";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@pstdio/ui-core/components";
import { MermaidDiagram } from "@pstdio/ui-core/mermaid";
import { MarkdownView } from "@pstdio/ui-core/rich-text-view";
import { resolveGalleryTheme } from "./gallery-theme";
import { Sample } from "./layout";

const markdown = `# Release note

The validation pass is **ready for review**.

- Inputs share the same hover and focus treatment.
- Menus, tabs, and alerts use the current theme.
- Composites cover full product surfaces.

| Area | Status |
| ---- | ------ |
| Theme mapping | Ready |
| UI Canvas | Ready |

\`\`\`ts
const foundation = resolveTheme(theme);
\`\`\``;

export const MarkdownPreview = () => (
  <Sample title="Markdown renderer">
    <Tabs defaultValue="preview">
      <TabsList aria-label="Markdown view">
        <TabsTab value="preview">Preview</TabsTab>
        <TabsTab value="source">Source</TabsTab>
      </TabsList>
      <TabsPanel value="preview">
        <MarkdownView text={markdown} />
      </TabsPanel>
      <TabsPanel value="source">
        <pre css={{ whiteSpace: "pre-wrap" }}>
          <code>{markdown}</code>
        </pre>
      </TabsPanel>
    </Tabs>
  </Sample>
);

const flowchart = `flowchart LR
  Draft --> Validate
  Validate --> Review
  Review --> Ship`;

export const Diagram = ({ theme }: { theme: CanvasTheme }) => {
  const { tokens } = resolveGalleryTheme(theme);
  const colors = {
    background: tokens["colors.bg"],
    surface: tokens["colors.bg.subtle"],
    foreground: tokens["colors.fg"],
    border: tokens["colors.border"],
  };
  return (
    <Sample title="Diagram renderer">
      <Tabs defaultValue="preview">
        <TabsList aria-label="Diagram view">
          <TabsTab value="preview">Preview</TabsTab>
          <TabsTab value="source">Source</TabsTab>
        </TabsList>
        <TabsPanel value="preview">
          <MermaidDiagram source={flowchart} colors={colors} label="Draft flows through Validate and Review to Ship" />
        </TabsPanel>
        <TabsPanel value="source">
          <pre css={{ whiteSpace: "pre-wrap" }}>
            <code>{flowchart}</code>
          </pre>
        </TabsPanel>
      </Tabs>
    </Sample>
  );
};
