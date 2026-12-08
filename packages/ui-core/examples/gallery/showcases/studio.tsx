import "@ui-sdk/core/web.css";
import "@pstdio/ui-core/styles.css";
import "./studio.css";
import type { CanvasTheme } from "@pstdio/canvas";
import { applyTheme } from "@pstdio/ui-core/runtime";
import { resolveTheme } from "@pstdio/ui-core/theme";
import { WorkbenchViewport } from "@pstdio/ui-core/workbench";
import { type ReactNode, useLayoutEffect } from "react";
import { resolveGalleryTheme } from "../gallery-theme";

const palettes = {
  Boombox: ["dark", "#121510", "#1a1e17", "#e7ebd8", "#c5e85b"],
  Kiln: ["dark", "#22252a", "#292d32", "#eceef0", "#f7b279"],
  Marmalade: ["dark", "#1a2228", "#252f36", "#e8eeed", "#81cbbf"],
  Pigeon: ["light", "#fdfcf9", "#f4f3ec", "#262c2b", "#286455"],
  Scribble: ["light", "#fcfaf4", "#f3eee1", "#3b372d", "#866747"],
  Zipline: ["dark", "#181921", "#20212c", "#e9e9f2", "#ac9bff"],
} as const;
export type StudioName = keyof typeof palettes;
export const Studio = ({ name, theme, children }: { name: StudioName; theme: CanvasTheme; children: ReactNode }) => {
  useLayoutEffect(() => {
    const [mode, bg, surface, fg, accent] = palettes[name];
    const appearance =
      theme.id === `showcase.${name.toLowerCase()}`
        ? resolveTheme(
            {
              colors: {
                "editor.background": bg,
                "editor.foreground": fg,
                "sideBar.background": surface,
                "panel.background": surface,
                "editorWidget.background": surface,
                focusBorder: accent,
                "button.background": accent,
                "button.foreground": mode === "dark" ? bg : "#ffffff",
              },
            },
            mode,
          )
        : resolveGalleryTheme(theme);
    applyTheme(document.documentElement, appearance);
  }, [name, theme]);
  return (
    <WorkbenchViewport className="studio" data-studio={name} aria-label={`${name} workspace`}>
      {children}
    </WorkbenchViewport>
  );
};
