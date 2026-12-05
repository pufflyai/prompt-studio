import { css } from "@emotion/react";

const border = "var(--pstdio-border-width) solid var(--pstdio-border-subtle)";

export const shell = css({
  display: "grid",
  gridTemplateRows: "minmax(0, 1fr)",
  boxSizing: "border-box",
  inlineSize: "100%",
  blockSize: "100dvh",
  padding: "var(--pstdio-space-xs) var(--pstdio-space-xs) 0",
  overflow: "hidden",
  backgroundColor: "var(--pstdio-editor-background)",
  fontSize: "var(--pstdio-font-small)",
  "& :is(h1, h2, p, pre)": { margin: 0 },
});

export const toolbar = css({
  display: "flex",
  alignItems: "center",
  boxSizing: "border-box",
  minInlineSize: 0,
  gap: "var(--pstdio-space-xs)",
  paddingInline: "var(--pstdio-space-md)",
  blockSize: "var(--pstdio-row-height)",
  "& > svg": { inlineSize: "var(--pstdio-icon-size)", blockSize: "var(--pstdio-icon-size)", flex: "none" },
});

export const status = css(toolbar, {
  blockSize: "var(--pstdio-control-height)",
  fontFamily: "var(--pstdio-font-navigation)",
  color: "var(--ui-muted-foreground)",
});

export const scroll = css({
  display: "grid",
  minBlockSize: 0,
  minInlineSize: 0,
  blockSize: "100%",
  border: 0,
  borderRadius: 0,
  '& > [data-slot="scroll-area-viewport"]': { blockSize: "100%", minBlockSize: 0 },
});

export const documentBody = css({
  display: "grid",
  alignContent: "start",
  gap: "var(--pstdio-space-lg)",
  maxInlineSize: "var(--pstdio-content-width)",
  marginInline: "auto",
  padding: "var(--pstdio-panel-padding)",
  "& :is(.pstdio-rich-text, .pstdio-rich-content, .pstdio-rich-toolbar)": { border: 0 },
  "& .pstdio-rich-content": { paddingInline: 0 },
});

export const sectionHeader = css(toolbar, { borderBlockEnd: border });
export const spacer = css({ flex: 1, minInlineSize: 0 });
export const compactIcon = css({
  "&&": {
    flex: "none",
    boxSizing: "border-box",
    inlineSize: "var(--pstdio-control-height-xs)",
    minInlineSize: 0,
    blockSize: "var(--pstdio-control-height-xs)",
    minBlockSize: 0,
    padding: 0,
  },
  "& > svg": { inlineSize: "var(--pstdio-icon-small)", blockSize: "var(--pstdio-icon-small)" },
});
