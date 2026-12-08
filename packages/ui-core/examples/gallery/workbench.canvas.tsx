import "@ui-sdk/core/web.css";
import "@pstdio/ui-core/styles.css";
import type { CanvasFrame, CanvasMeta, CanvasTheme } from "@pstdio/canvas";
import { applyTheme } from "@pstdio/ui-core/runtime";
import { createMonacoTheme } from "@pstdio/ui-core/theme";
import { useLayoutEffect } from "react";
import { resolveGalleryTheme } from "./gallery-theme";
import { WorkbenchExample } from "./workbench/workbench";

export default {
  title: "Workbench/Default workspace",
  description: "Open project Home, browse project resources, move panels and tabs, or continue a conversation.",
  fullscreen: true,
} satisfies CanvasMeta;

const Preview = ({ theme }: { theme: CanvasTheme }) => {
  const resolved = resolveGalleryTheme(theme);
  useLayoutEffect(() => applyTheme(document.documentElement, resolved), [resolved]);
  const editorColors = Object.fromEntries(
    Object.entries(resolved.tokens)
      .filter(([name]) => name.startsWith("colors.vscode."))
      .map(([name, value]) => [name.slice("colors.vscode.".length), value]),
  );
  const editorTheme = createMonacoTheme(resolved.mode, {
    colors: {
      "editor.background": resolved.variables["--ui-background"],
      "editor.foreground": resolved.variables["--ui-foreground"],
      ...editorColors,
    },
  });
  return <WorkbenchExample themeMode={resolved.mode} editorTheme={editorTheme} />;
};

export const Workbench = {
  name: "Default workspace",
  render: (_, { theme }) => <Preview theme={theme} />,
} satisfies CanvasFrame;
