import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { AttachmentList } from "@/components/chat-ui/components/attachment-list";
import { createExamples } from "../../create-examples";

const meta: CanvasMeta<typeof AttachmentList> = {
  component: AttachmentList,
};
type Story = CanvasFrame<typeof AttachmentList>;
const sampleAttachments = ["workspace/analysis/report.md", "workspace/data/users.csv"];
export const Default: Story = {
  id: "patterns-chat-attachment-list--default",
  args: {
    attachments: sampleAttachments,
    onSelect: (resourceId) => console.log("Selected:", resourceId),
    onRemove: (resourceId) => console.log("Remove:", resourceId),
  },
};

export const AttachmentListExamples = createExamples(meta, { Default });
