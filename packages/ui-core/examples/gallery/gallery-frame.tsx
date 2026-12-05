/** @jsxImportSource @emotion/react */
import "@ui-sdk/core/web.css";
import "@pstdio/ui-core/styles.css";
import { css } from "@emotion/react";
import type { CanvasTheme } from "@pstdio/canvas";
import { applyTheme } from "@pstdio/ui-core/runtime";
import { type ReactNode, useLayoutEffect } from "react";
import { Foundations } from "./foundations";
import { resolveGalleryTheme } from "./gallery-theme";
import { stack } from "./layout";

const gallery = css({
  boxSizing: "border-box",
  minBlockSize: "100vh",
  inlineSize: "100%",
  maxInlineSize: "var(--pstdio-page-width)",
  marginInline: "auto",
  padding: "calc(var(--pstdio-panel-padding) + var(--pstdio-space-md))",
  "& h1, & h2, & h3, & p, & dl, & dd, & figure": { margin: 0 },
  "& h1": { fontSize: "var(--pstdio-font-title)" },
  "& h2": { fontSize: "var(--pstdio-font-heading)" },
  "& h3": { fontSize: "var(--ui-font-size)" },
});

export const Gallery = ({
  canvasTheme,
  title,
  children,
}: {
  canvasTheme: CanvasTheme;
  title?: string;
  children: ReactNode;
}) => {
  const theme = resolveGalleryTheme(canvasTheme);
  useLayoutEffect(() => applyTheme(document.documentElement, theme), [theme]);

  return (
    <main css={[gallery, stack]}>
      {title && <h1>{title}</h1>}
      {children}
    </main>
  );
};

export const ControlsGallery = ({ theme }: { theme: CanvasTheme }) => (
  <Gallery canvasTheme={theme} title="UI Core Components">
    <Foundations />
  </Gallery>
);
