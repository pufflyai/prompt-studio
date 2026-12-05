import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ExtensionReplacementConfirmation } from "./extension-replacement-confirmation";

const meta = {
  title: "UI V1/Product/Settings/Extensions/Replace extension",
  component: ExtensionReplacementConfirmation,
} satisfies CanvasMeta<typeof ExtensionReplacementConfirmation>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const ExistingExtension: Story = {
  id: "settings-extension-replacement-confirmation--existing-extension",
  args: { replacement: { name: "My Tool", retry: async () => {} }, onClose: () => {} },
};
