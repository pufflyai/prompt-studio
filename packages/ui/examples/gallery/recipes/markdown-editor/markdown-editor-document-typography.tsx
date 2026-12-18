import { Stack, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { MarkdownEditor } from "@/components/rich-text/markdown-editor/markdown-editor";
import { createExamples } from "../../create-examples";

const document = `# Field notes

Document text uses the theme's document typeface, while the interface around it keeps the body typeface. Links such as [the theme guide](https://prompt.studio/docs) use the theme's link color.

## Reading list

- A list item inherits the document typeface.
- So do **bold** and *italic* text, while \`inline code\` keeps the mono typeface.

> A quote reads in the document typeface too.

1. Numbered items follow the same type.
2. Another [link inside a list](https://prompt.studio).

| Source | Note |
| ------ | ---- |
| [Theme guide](https://prompt.studio/docs) | Table text and links follow the theme too. |
`;

const DocumentTypography = () => (
  <Stack gap="md">
    <Text textStyle="heading/display/M">Display typeface</Text>
    <Text textStyle="paragraph/M/regular" color="fg.muted">
      Interface text keeps the body typeface.
    </Text>
    <MarkdownEditor ariaLabel="Empty document" defaultState="" placeholder="Start a note…" isEditable />
    <MarkdownEditor ariaLabel="Document typography editor" defaultState={document} isEditable />
  </Stack>
);

const meta: CanvasMeta<typeof MarkdownEditor> = {
  component: MarkdownEditor,
};

export const SerifDocument: CanvasFrame<typeof MarkdownEditor> = {
  render: () => <DocumentTypography />,
};

export const MarkdownEditorDocumentTypographyExamples = createExamples(meta, { SerifDocument });
