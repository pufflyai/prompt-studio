import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Chip } from "@/components/primitives/chip";
import { createExamples } from "../../create-examples";

const meta = {
  component: Chip,
  args: {
    children: "Bug",
  },
} satisfies CanvasMeta<typeof Chip>;
type Story = CanvasFrame<typeof meta>;
export const Default: Story = {
  id: "components-data-display-chip--default",
};

export const ChipExamples = createExamples(meta, { Default });
