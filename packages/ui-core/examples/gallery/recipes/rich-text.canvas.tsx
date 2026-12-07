import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { MarkdownExample, RichTextExample } from "../rich-text-example";

export default {
  title: "Recipes/Rich text editor",
  fullscreen: true,
} satisfies CanvasMeta;

export const RichText = {
  name: "Rich text editor",
  args: { focusOutline: false, dividerAction: true, askAgent: true, slashCommands: true, resourceReferences: true },
  controls: {
    focusOutline: { type: "boolean", label: "Editor focus outline" },
    dividerAction: { type: "boolean", label: "Divider" },
    askAgent: { type: "boolean", label: "Ask agent action" },
    slashCommands: { type: "boolean", label: "Slash commands" },
    resourceReferences: { type: "boolean", label: "Resource references" },
  },
  render: ({ focusOutline, dividerAction, askAgent, slashCommands, resourceReferences }, { theme }) => (
    <Gallery canvasTheme={theme} title="Rich text editor">
      <RichTextExample
        focusOutline={focusOutline}
        dividerAction={dividerAction}
        askAgent={askAgent}
        slashCommands={slashCommands}
        resourceReferences={resourceReferences}
      />
    </Gallery>
  ),
} satisfies CanvasFrame;

export const Preview = {
  name: "Read-only Markdown",
  render: (_, { theme }) => (
    <Gallery canvasTheme={theme} title="Read-only Markdown">
      <MarkdownExample />
    </Gallery>
  ),
} satisfies CanvasFrame;
