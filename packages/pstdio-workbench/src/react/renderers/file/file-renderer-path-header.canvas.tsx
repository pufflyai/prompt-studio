import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { FileRendererPathHeader } from "pstdio-dashboard/workbench-source/renderers/file/file-renderer-path-header.tsx";
import { WorkbenchThemeProvider } from "pstdio-dashboard/workbench-source/shell/theme/workbench-theme-provider.tsx";

const meta = {
  title: "Product/Workbench/File editor/Save status",
  component: FileRendererPathHeader,
  decorators: [
    (Story) => (
      <WorkbenchThemeProvider>
        <Story />
      </WorkbenchThemeProvider>
    ),
  ],
  args: { fileName: "notes.ts", filePath: "src/notes.ts" },
} satisfies CanvasMeta<typeof FileRendererPathHeader>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const Saved: Story = {
  id: "pstdio-workbench-file-editor-save-status--saved",
  description: "The file path header has a subtle bottom border separating it from the editor.",
};
export const Unsaved: Story = {
  id: "pstdio-workbench-file-editor-save-status--unsaved",
  args: { dirty: true },
};
export const Saving: Story = {
  id: "pstdio-workbench-file-editor-save-status--saving",
  args: { dirty: true },
  description: "A pending write keeps the manual unsaved marker stable without a saving status.",
};
