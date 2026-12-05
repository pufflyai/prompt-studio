import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { createExtensionPreview } from "../onboarding/extension-preview";
import pageExtension, { guidePage } from "../onboarding/extensions/page-extension";
import { OnboardingFrame } from "../onboarding/onboarding-frame";

const meta = {
  title: "UI V1/Product/Reference/Extension API/Overview",
} satisfies CanvasMeta;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const RunnableExample: Story = {
  id: "pstdio-workbench-reference-extension-api--runnable-example",
  name: "Runnable example",
  description: "An extension declares native file views, pages, and sidebar navigation items.",
  render: () => <OnboardingFrame createWorkbench={() => createExtensionPreview(pageExtension, guidePage.id)} />,
};
