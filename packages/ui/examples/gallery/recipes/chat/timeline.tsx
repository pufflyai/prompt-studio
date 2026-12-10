import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { TimelineFromJSON } from "@/components/chat-ui/components/timeline";
import { createExamples } from "../../create-examples";

const meta = {
  component: TimelineFromJSON,
} satisfies CanvasMeta<typeof TimelineFromJSON>;
type Story = CanvasFrame<typeof meta>;
export const Diff: Story = {
  id: "patterns-chat-timeline--diff",
  args: {
    data: {
      items: [
        {
          title: [{ kind: "text", text: "Updated greeting" }],
          blocks: [
            {
              type: "diff",
              language: "typescript",
              original: 'const greeting = "hello";\n',
              modified: 'const greeting = "welcome";\n',
            },
          ],
        },
      ],
    },
  },
};

export const TimelineExamples = createExamples(meta, { Diff });
