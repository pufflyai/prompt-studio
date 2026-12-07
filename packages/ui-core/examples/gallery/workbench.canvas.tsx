import "@ui-sdk/core/web.css";
import "@pstdio/ui-core/styles.css";
import type { CanvasFrame, CanvasMeta, CanvasTheme } from "@pstdio/canvas";
import { applyTheme } from "@pstdio/ui-core/runtime";
import { useLayoutEffect } from "react";
import { resolveGalleryTheme } from "./gallery-theme";
import { WorkbenchExample } from "./workbench/workbench";

export default {
  title: "Workbench/Default workspace",
  description:
    "An interactive Workbench assembled with UI Core controls. Layout, notes, and review activity use local sample data.",
  fullscreen: true,
} satisfies CanvasMeta;

const Preview = ({ theme }: { theme: CanvasTheme }) => {
  useLayoutEffect(() => applyTheme(document.documentElement, resolveGalleryTheme(theme)), [theme]);
  return <WorkbenchExample />;
};

export const Workbench = {
  name: "Default workspace",
  render: (_, { theme }) => <Preview theme={theme} />,
} satisfies CanvasFrame;
