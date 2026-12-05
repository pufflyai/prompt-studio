import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { createViewsWorkbench } from "../onboarding/core/views";
import { OnboardingFrame } from "../onboarding/onboarding-frame";

const meta = {
  title: "UI V1/Product/Reference/Core API/Overview",
} satisfies CanvasMeta;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const RunnableExample: Story = {
  id: "pstdio-workbench-reference-core-api--runnable-example",
  name: "Runnable example",
  description: "A host registers React Views, then places them in workbench regions.",
  render: () => <OnboardingFrame createWorkbench={createViewsWorkbench} />,
};
