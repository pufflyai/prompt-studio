import { Box } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { MarkdownEditor } from "@/components/rich-text/markdown-editor/markdown-editor";
import { createExamples } from "../../create-examples";
import { mermaidFixtures } from "../editors/mermaid-fixtures";
import { scrollingMarkdown } from "./markdown-editor-scrolling.play";

const message = `
# MarkdownEditor

This is a rich message rendered from Markdown.

- Supports lists
- Links like [Pufflig](https://pufflig.com)
- Quotes

> A nice quote to demo the Quote node.

| Feature | Supported |
| ------- | --------- |
| Tables  | ✅         |
| Links   | ✅         |
| Lists   | ✅         |

---

## Subheading
Some more text under a subheading.

---

## Table Example

| Name | Value |
| ---- | ----- |
| Foo  | Bar   |
| Baz  | Qux   |

---

# Heading 1

## Heading 2

### Heading 3

### A longer heading that wraps across multiple lines to show the spacing between lines when reading and editing Markdown in a narrow document

This paragraph has **bold**, *italic*, ~~strikethrough~~ text and <u>underline</u>.

Inline link to [Chakra UI](https://chakra-ui.com).

ReferenceLink token examples:
- {{link('$PROJECT/sources/orders.csv')}}
- {{link('$PROJECT/sources/readme.md')}}

---

# Checklists

- [ ] Unchecked todo item
- [x] Completed todo item
- [ ] Another pending task

---

# Nested Lists

- Fruits
  - Apple
  - Banana
  - Orange
- Vegetables
  - Carrot
  - Lettuce

1. First
2. Second
   1. Second.A
   2. Second.B

---

A paragraph above the rule.

---

> This is a blockquote.
> It can span multiple lines.

\\[ G_{\\mu\\nu} + \\Lambda g_{\\mu\\nu} = \\frac{8\\pi G}{c^4} T_{\\mu\\nu} \\]
Where: \\( G_{\\mu\\nu} \\) is the Einstein tensor, which represents the curvature of spacetime. \\( \\Lambda \\) is the cosmological constant. \\( g_{\\mu\\nu} \\) is the metric tensor, which describes the geometry of spacetime. \\( G \\) is the gravitational constant. \\( c \\) is the speed of light in a vacuum. \\( T_{\\mu\\nu} \\) is the stress-energy tensor, which represents the distribution of matter and energy in spacetime.

\\[
\\begin{align}
a + b &= c \\\\
d + e &= f \\\\
g + h &= i
\\end{align}
\\]

---

## Code Blocks

SQL:

\`\`\`sql
CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

SELECT id, email
FROM users
WHERE created_at > NOW() - INTERVAL '7 days'
ORDER BY created_at DESC;
\`\`\`

Python:

\`\`\`python
def fib(n: int):
    a, b = 0, 1
    for _ in range(n):
        yield a
        a, b = b, a + b

print(list(fib(10)))
\`\`\`
`;
const buildMermaidMessage = (title: string, code: string) => `
# ${title}

\`\`\`mermaid
${code}
\`\`\`
`;
const mermaidMessage = buildMermaidMessage("Mermaid Diagram", mermaidFixtures.ps81Flowchart);
const invalidMermaidMessage = buildMermaidMessage("Broken Mermaid", mermaidFixtures.invalid);
const mermaidEditedMessage = buildMermaidMessage("Mermaid Edit Workflow", mermaidFixtures.ps81Flowchart);
const editableCodeBlockMessage = `
# Code Authoring

Click into the code block below to edit it inline, use the floating toolbar to insert another code block from a cursor position, and use the copy button on the block chrome.

\`\`\`ts
export function greet(name: string) {
  return \`Hello, \${name}\`;
}
\`\`\`
`;
const MermaidEditWorkflowStory = () => {
  const [markdown, setMarkdown] = useState(mermaidEditedMessage);
  return (
    <>
      <MarkdownEditor defaultState={mermaidEditedMessage} isEditable onChange={setMarkdown} />
      <pre data-testid="markdown-editor-output">{markdown}</pre>
    </>
  );
};
const liveShortcutsMessage = `# Live Markdown Shortcuts

Use this editor to exercise live markdown formatting. Try:

- Start a new line and type \`-\` then a space for a bullet list.
- Type \`1.\` then a space for an ordered list.
- Type \`#\`..\`######\` then a space for headings.
- Type \`>\` then a space for a blockquote. Press Shift+Enter to continue it, or Enter to leave it.
- Wrap text with \`**\`, \`*\`, or \`~~\` for bold, italic, strike.
- Wrap text with backticks for inline code.
- Type \`---\` on its own line for a horizontal rule.
`;
const LiveShortcutsStory = () => {
  const [markdown, setMarkdown] = useState(liveShortcutsMessage);
  return (
    <>
      <MarkdownEditor defaultState={liveShortcutsMessage} isEditable onChange={setMarkdown} />
      <pre data-testid="markdown-editor-output">{markdown}</pre>
    </>
  );
};
const meta: CanvasMeta<typeof MarkdownEditor> = {
  component: MarkdownEditor,
  decorators: [
    (Story) => (
      <ScrollArea height="520px" bg="bg" borderWidth="1px" borderColor="border.subtle">
        <Story />
      </ScrollArea>
    ),
  ],
  args: {
    debug: false,
    isEditable: true,
    defaultState: message,
  },
};
type Story = CanvasFrame<typeof MarkdownEditor>;
export const Basic: Story = {
  id: "patterns-editors-markdown-editor--basic",
};
export const EmptyWithPlaceholder: Story = {
  id: "patterns-editors-markdown-editor--empty-with-placeholder",
  args: {
    defaultState: "",
    placeholder: "Start writing Markdown...",
  },
};
export const MermaidPreviewAndEdit: Story = {
  id: "patterns-editors-markdown-editor--mermaid-preview-and-edit",
  args: {
    defaultState: mermaidMessage,
    isEditable: true,
  },
};
export const MermaidEditPreviewWorkflow: Story = {
  id: "patterns-editors-markdown-editor--mermaid-edit-preview-workflow",
  render: () => <MermaidEditWorkflowStory />,
};
export const MermaidSyntaxError: Story = {
  id: "patterns-editors-markdown-editor--mermaid-syntax-error",
  args: {
    defaultState: invalidMermaidMessage,
    isEditable: true,
  },
};
export const MermaidReadOnly: Story = {
  id: "patterns-editors-markdown-editor--mermaid-read-only",
  args: {
    defaultState: mermaidMessage,
    isEditable: false,
  },
};
export const MermaidSequenceDiagram: Story = {
  id: "patterns-editors-markdown-editor--mermaid-sequence-diagram",
  args: {
    defaultState: buildMermaidMessage("Mermaid Sequence Diagram", mermaidFixtures.sequence),
    isEditable: true,
  },
};
export const MermaidStateDiagram: Story = {
  id: "patterns-editors-markdown-editor--mermaid-state-diagram",
  args: {
    defaultState: buildMermaidMessage("Mermaid State Diagram", mermaidFixtures.state),
    isEditable: true,
  },
};
export const MermaidEntityRelationshipDiagram: Story = {
  id: "patterns-editors-markdown-editor--mermaid-entity-relationship-diagram",
  args: {
    defaultState: buildMermaidMessage("Mermaid Entity Relationship Diagram", mermaidFixtures.er),
    isEditable: true,
  },
};
export const MermaidClassDiagram: Story = {
  id: "patterns-editors-markdown-editor--mermaid-class-diagram",
  args: {
    defaultState: buildMermaidMessage("Mermaid Class Diagram", mermaidFixtures.class),
    isEditable: true,
  },
};
export const MermaidGanttChart: Story = {
  id: "patterns-editors-markdown-editor--mermaid-gantt-chart",
  args: {
    defaultState: buildMermaidMessage("Mermaid Gantt Chart", mermaidFixtures.gantt),
    isEditable: true,
  },
};
export const EditableCodeBlocks: Story = {
  id: "patterns-editors-markdown-editor--editable-code-blocks",
  args: {
    defaultState: editableCodeBlockMessage,
    isEditable: true,
  },
};
export const LiveMarkdownShortcuts: Story = {
  id: "patterns-editors-markdown-editor--live-markdown-shortcuts",
  render: () => <LiveShortcutsStory />,
};
export const SelectionToolbarEditorScroll: Story = {
  id: "patterns-editors-markdown-editor--selection-toolbar-editor-scroll",
  args: { defaultState: scrollingMarkdown },
  render: (args) => (
    <Box height="360px">
      <MarkdownEditor {...args} />
    </Box>
  ),
};
export const SelectionToolbarAncestorScroll: Story = {
  id: "patterns-editors-markdown-editor--selection-toolbar-ancestor-scroll",
  args: { defaultState: scrollingMarkdown, scrollable: false },
};
/** Empty documents and their placeholder share the larger document inset. */
export const EmptyDocument: Story = {
  id: "patterns-editors-markdown-editor--empty-document",
  args: { defaultState: "", isEditable: true, placeholder: "Describe the tool you need...", fullWidth: true },
  render: (args) => (
    <Box height="320px">
      <MarkdownEditor {...args} />
    </Box>
  ),
};

const ImageFilesExample = () => {
  const [files] = useState(() => {
    const images = new Map<string, File>();
    return {
      async upload(file: File) {
        const source = `canvas-image:${images.size + 1}`;
        images.set(source, file);
        return {
          source,
          async discard() {
            images.delete(source);
          },
        };
      },
      async read(source: string) {
        return images.get(source) ?? null;
      },
    };
  });
  return <MarkdownEditor isEditable imageFiles={files} defaultState="## Illustrations" />;
};

export const ImageFiles: Story = {
  id: "patterns-editors-markdown-editor--image-files",
  description:
    "Choose Image from the slash menu to open the system file picker, or drop an image into the document. Added images display inline.",
  render: () => <ImageFilesExample />,
};

export const MarkdownEditorExamples = createExamples(meta, {
  Basic,
  EmptyWithPlaceholder,
  MermaidPreviewAndEdit,
  MermaidEditPreviewWorkflow,
  MermaidSyntaxError,
  MermaidReadOnly,
  MermaidSequenceDiagram,
  MermaidStateDiagram,
  MermaidEntityRelationshipDiagram,
  MermaidClassDiagram,
  MermaidGanttChart,
  EditableCodeBlocks,
  LiveMarkdownShortcuts,
  SelectionToolbarEditorScroll,
  SelectionToolbarAncestorScroll,
  EmptyDocument,
  ImageFiles,
});
