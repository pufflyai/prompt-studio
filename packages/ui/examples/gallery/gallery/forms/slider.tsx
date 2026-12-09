import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import type { ReactNode } from "react";
import { Slider } from "@/components/primitives/slider";
import { createExamples } from "../../create-examples";

const meta = {
  component: Slider,
  args: {
    min: 0,
    max: 100,
    defaultValue: [40],
  },
  decorators: [
    (Story: () => ReactNode) => (
      <div style={{ padding: "24px", width: "320px" }}>
        <Story />
      </div>
    ),
  ],
} satisfies CanvasMeta<typeof Slider>;
type Story = CanvasFrame<typeof meta>;
export const SquareTrack: Story = {
  id: "components-inputs-slider--square-track",
};

export const SliderExamples = createExamples(meta, { SquareTrack });
