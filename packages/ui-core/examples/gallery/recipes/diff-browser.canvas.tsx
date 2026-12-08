/** @jsxImportSource @emotion/react */
import type { CanvasFrame, CanvasMeta, CanvasTheme } from "@pstdio/canvas";
import { DiffBrowser, type DiffBrowserFile } from "@pstdio/ui-core/workbench";
import { useState } from "react";
import { Gallery } from "../gallery-frame";

const files: DiffBrowserFile[] = [
  { path: "README.md", change: "Modified", additions: 1, deletions: 1 },
  { path: "docs/preview.png", change: "Added", kind: "binary" },
  { path: "bun.lock", change: "Modified", kind: "generated" },
  { path: "docs/catalog.md", change: "Modified", additions: 1200, deletions: 1 },
  { path: "docs/offline.md", change: "Modified" },
];

const Example = ({ theme }: { theme: CanvasTheme }) => {
  const [selected, setSelected] = useState(files[0].path);
  return (
    <Gallery canvasTheme={theme} title="File changes">
      <div css={{ blockSize: "var(--pstdio-chat-height)" }}>
        <DiffBrowser
          files={files}
          selected={selected}
          onSelect={setSelected}
          loadDiff={async (file, signal) => {
            await new Promise((resolve) => setTimeout(resolve, 200));
            signal.throwIfAborted();
            if (file.path === "docs/offline.md") throw new Error("The changes are unavailable.");
            if (file.path === "bun.lock") return { baseline: "version = 1", text: "version = 2" };
            if (file.path === "docs/catalog.md")
              return {
                baseline: "# Catalog",
                text: Array.from({ length: 1200 }, (_, index) => `Section ${index + 1}`).join("\n"),
              };
            return { baseline: "# Release notes\n\nPreview build.", text: "# Release notes\n\nReady for review." };
          }}
        />
      </div>
    </Gallery>
  );
};
export default { title: "Recipes/File changes", fullscreen: true } satisfies CanvasMeta;
export const Changes = { render: (_args, { theme }) => <Example theme={theme} /> } satisfies CanvasFrame;
