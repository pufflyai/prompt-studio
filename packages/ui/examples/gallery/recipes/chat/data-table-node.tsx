import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { MarkdownEditor } from "@/components/rich-text/markdown-editor/markdown-editor";
import { RichMessage } from "@/components/rich-text/rich-message/rich-message";
import { createExamples } from "../../create-examples";

const meta: CanvasMeta<typeof RichMessage> = {
  component: RichMessage,
};
type Story = CanvasFrame<typeof RichMessage>;
const tableMarkdown = `# DataTableNode Demo

This demonstrates how markdown tables are rendered using the new DataTableNode instead of editable table nodes.

## Simple Table

| Name | Age | Department |
|------|-----|------------|
| Alice| 28  | Engineering|
| Bob  | 34  | Design     |
| Carol| 31  | Marketing  |

## Data Types Table

| Field | Value | Type | Active |
|-------|-------|------|--------|
| Temperature | 23.5 | number | true |
| Status | Running | string | true |
| Count | 42 | number | false |
| Mode | Auto | string | true |

This table shows different data types that are properly handled by the DataTable component with appropriate icons and formatting.
`;
export const TableInRichText: Story = {
  id: "patterns-chat-data-table-node--table-in-rich-text",
  args: {
    defaultState: tableMarkdown,
    debug: false,
  },
};
export const WrappedChatTable: Story = {
  id: "patterns-chat-data-table-node--wrapped-chat-table",
  args: {
    defaultState: `| Task | Details |
| --- | --- |
| Review | Read the proposed changes and confirm that the shared tools work together for people who never read the code. |`,
    fullWidth: true,
  },
};
export const IndependentTableViews: Story = {
  id: "patterns-chat-data-table-node--independent-table-views",
  render: () => (
    <>
      <MarkdownEditor defaultState={"| Task | Details |\n| --- | --- |\n| Review | Editor table |"} isEditable />
      <RichMessage defaultState={"| Task | Details |\n| --- | --- |\n| Review | First chat table |"} fullWidth />
      <RichMessage defaultState={"| Task | Details |\n| --- | --- |\n| Review | Second chat table |"} fullWidth />
    </>
  ),
};
export const DebugMode: Story = {
  id: "patterns-chat-data-table-node--debug-mode",
  args: {
    defaultState: tableMarkdown,
    debug: true,
  },
};

export const DataTableNodeExamples = createExamples(meta, {
  TableInRichText,
  WrappedChatTable,
  IndependentTableViews,
  DebugMode,
});
