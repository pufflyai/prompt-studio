import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { FileRendererErrorNotice } from "../../../../renderers/file/file-renderer-error-notice";
import { WorkbenchThemeProvider } from "../../../../shell/theme/workbench-theme-provider";

const meta = {
  title: "Product/Workbench/File editor/Resource removed",
  component: FileRendererErrorNotice,
  decorators: [
    (Story) => (
      <WorkbenchThemeProvider>
        <Story />
      </WorkbenchThemeProvider>
    ),
  ],
} satisfies CanvasMeta<typeof FileRendererErrorNotice>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const RetainedDraft: Story = {
  id: "pstdio-workbench-file-editor-resource-removed--retained-draft",
  args: {
    message: "This resource was removed. Your draft is kept here. Copy it before closing this tab.",
  },
};
