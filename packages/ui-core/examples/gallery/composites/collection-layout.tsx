/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";

export const collectionSurface = css({
  minInlineSize: 0,
  border: "var(--pstdio-border-width) solid var(--pstdio-border-subtle)",
  borderRadius: "var(--ui-radius)",
  backgroundColor: "var(--ui-background)",
  overflow: "hidden",
  fontSize: "var(--pstdio-font-small)",
});

export const collectionCriteria = css({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "var(--ui-spacing)",
  padding: "var(--ui-spacing) var(--pstdio-space-md)",
  borderBlockEnd: "var(--pstdio-border-width) solid var(--pstdio-border-subtle)",
});

export { type Signal, StatusLabel, signalColor } from "@pstdio/ui-core/components";
