import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { MarkdownEditor } from "@/components/rich-text/markdown-editor/markdown-editor";
import { createExamples } from "../../create-examples";

const document = `# Field notes

Paragraphs use the theme's document size and line height. Without them, document text stays at 14px with a 171% line height.

## Second-level heading

Headings use the theme's heading sizes and weight. Without them, they keep the shared editor's sizes and a medium weight.

### Third-level heading

- List items follow the paragraph size.
- So does **bold** and *italic* text.
`;

const meta: CanvasMeta<typeof MarkdownEditor> = {
  component: MarkdownEditor,
};

export const ThemedSizes: CanvasFrame<typeof MarkdownEditor> = {
  render: () => <MarkdownEditor ariaLabel="Document sizes editor" defaultState={document} isEditable />,
};

export const MarkdownEditorDocumentSizesExamples = createExamples(meta, { ThemedSizes });
