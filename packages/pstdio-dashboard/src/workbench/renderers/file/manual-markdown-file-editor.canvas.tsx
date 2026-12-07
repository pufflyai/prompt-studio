import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useState } from "react";

import { createWorkbench, getWorkbenchRenderers } from "../../model";
import { WorkbenchThemeProvider } from "../../shell/theme/workbench-theme-provider";
import { WorkbenchFileRendererView } from "./file-renderer-view";

const ManualMarkdownFile = () => {
  const [saved, setSaved] = useState({ count: 0, content: "" });
  const [open, setOpen] = useState(true);
  const [fixture] = useState(() => {
    const workbench = createWorkbench();
    const renderers = getWorkbenchRenderers(workbench);
    renderers.registerFileRenderer({
      id: "manual-markdown",
      title: "Manual Markdown",
      saveMode: "manual",
      documentKey: () => "manual.md",
      load: () => ({
        fileName: "manual.md",
        filePath: "manual.md",
        content: "# Manual file\n\nInitial content.",
        documentSource: { kind: "workspace", path: "manual.md" },
      }),
      save: (_resource, content) => {
        setSaved((previous) => ({ count: previous.count + 1, content }));
      },
      connectDocument: () => {
        throw new Error("A manual file must not connect to the autosaving native document session.");
      },
    });
    return { workbench, contribution: renderers.getFileRenderer("manual-markdown")! };
  });
  return (
    <WorkbenchThemeProvider>
      <div style={{ height: "var(--pstdio-space-2xl)" }}>
        <SdkButton onClick={() => setOpen(false)}>Close file</SdkButton>
        <output aria-label="Save count">{saved.count}</output>
        <output aria-label="Saved content">{saved.content}</output>
        {open && <WorkbenchFileRendererView workbench={fixture.workbench} contribution={fixture.contribution} />}
      </div>
    </WorkbenchThemeProvider>
  );
};

const meta = {
  title: "UI V1/Product/Workbench/File editor/Manual Markdown editor",
  component: ManualMarkdownFile,
} satisfies CanvasMeta<typeof ManualMarkdownFile>;
export default meta;
type Story = CanvasFrame<typeof meta>;

export const ExplicitSave: Story = {
  id: "manual-markdown--explicit-save",
};
