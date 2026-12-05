import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { TimelineFromJSON } from "./timeline";

const meta = {
  title: "UI V1/Design system/Patterns/Chat/Timeline",
  component: TimelineFromJSON,
} satisfies CanvasMeta<typeof TimelineFromJSON>;
export default meta;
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
