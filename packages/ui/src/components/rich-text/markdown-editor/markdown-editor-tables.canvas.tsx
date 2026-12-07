import { Box, Text, Textarea } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { MarkdownEditor } from "./markdown-editor";
import {
  difficultMarkdownTableFixture,
  largeMarkdownTableFixture,
  preservedCommentFixture,
} from "./markdown-table.story-fixture";

interface EditableTableDemoProps {
  initialValue: string;
}
const EditableTableDemo = (props: EditableTableDemoProps) => {
  const { initialValue } = props;
  const [markdown, setMarkdown] = useState(initialValue);
  return (
    <div
      className="pstdio-grid"
      style={{
        gridTemplateRows: "minmax(0, 1fr) auto",
        height: "calc(100vh - var(--chakra-spacing-lg))",
        gap: "var(--pstdio-space-lg)",
      }}
    >
      <Box minHeight="0" borderWidth="1px" borderColor="border.subtle" borderRadius="md" overflow="hidden">
        <MarkdownEditor defaultState={initialValue} isEditable onChange={setMarkdown} />
      </Box>
      <div>
        <Text textStyle="label/S/medium" marginBottom="2xs">
          Live emitted Markdown
        </Text>
        <Textarea
          value={markdown}
          readOnly
          autoresize
          maxHeight="48"
          fontFamily="mono"
          textStyle="paragraph/S/regular"
        />
      </div>
    </div>
  );
};
const meta = {
  title: "UI V1/Design system/Patterns/Editors/Markdown editor/Tables",
  component: MarkdownEditor,
  fullscreen: true,
  decorators: [
    (Story) => (
      <div style={{ padding: "var(--pstdio-space-lg)", background: "var(--ui-background)" }}>
        <Story />
      </div>
    ),
  ],
} satisfies CanvasMeta<typeof MarkdownEditor>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const EditableLargeTable: Story = {
  id: "patterns-editors-markdown-editor-tables--editable-large-table",
  render: () => <EditableTableDemo initialValue={largeMarkdownTableFixture} />,
};
export const SlashCommands: Story = {
  id: "patterns-editors-markdown-editor-tables--slash-commands",
  render: () => <EditableTableDemo initialValue="" />,
};
export const TallImageEditing: Story = {
  id: "patterns-editors-markdown-editor-tables--tall-image-editing",
  render: () => (
    <div
      style={{
        height: "calc(100vh - var(--chakra-spacing-lg))",
        borderWidth: "1px",
        borderStyle: "solid",
        borderColor: "var(--pstdio-border-subtle)",
      }}
    >
      <MarkdownEditor defaultState="" isEditable />
    </div>
  ),
};
export const DifficultTableSyntax: Story = {
  id: "patterns-editors-markdown-editor-tables--difficult-table-syntax",
  render: () => <EditableTableDemo initialValue={difficultMarkdownTableFixture} />,
};
export const HiddenPreservedComments: Story = {
  id: "patterns-editors-markdown-editor-tables--hidden-preserved-comments",
  render: () => <EditableTableDemo initialValue={preservedCommentFixture} />,
};
export const ReadOnlyRenderedContent: Story = {
  id: "patterns-editors-markdown-editor-tables--read-only-rendered-content",
  args: {
    defaultState: difficultMarkdownTableFixture,
    isEditable: false,
  },
  render: (args) => (
    <Box borderWidth="1px" borderColor="border.subtle" borderRadius="md">
      <MarkdownEditor {...args} />
    </Box>
  ),
};
