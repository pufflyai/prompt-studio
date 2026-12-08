import { css } from "@emotion/react";

const border = "var(--pstdio-border-width) solid var(--pstdio-border-subtle)";

const frame = css({
  boxSizing: "border-box",
  minInlineSize: 0,
  minBlockSize: 0,
  blockSize: "100%",
  overflow: "hidden",
  border,
  borderRadius: "calc(var(--ui-radius) * 2)",
  backgroundColor: "var(--pstdio-editor-background)",
});

export const separator = css({
  '&[data-orientation="horizontal"]': {
    inlineSize: "var(--pstdio-space-xs)",
    '&[data-closed][data-position="before"]': { marginInlineEnd: "calc(-1 * var(--pstdio-space-xs))" },
    '&[data-closed][data-position="after"]': { marginInlineStart: "calc(-1 * var(--pstdio-space-xs))" },
  },
  '&[data-orientation="vertical"]': {
    blockSize: "var(--pstdio-space-xs)",
    '&[data-closed][data-position="before"]': { marginBlockEnd: "calc(-1 * var(--pstdio-space-xs))" },
    '&[data-closed][data-position="after"]': { marginBlockStart: "calc(-1 * var(--pstdio-space-xs))" },
  },
  "&&": {
    position: "relative",
    zIndex: 1,
    border: 0,
    borderRadius: 0,
    background: "transparent",
    boxShadow: "none",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  "&::before": { content: '""', position: "absolute", inset: "0 -4px" },
  "&[aria-orientation=horizontal]::before": { inset: "-4px 0" },
  "& [data-part=grip]": { display: "flex", gap: 2, pointerEvents: "none" },
  "&[aria-orientation=vertical] [data-part=grip]": { flexDirection: "column" },
  "& [data-part=grip] i": { width: 2, height: 2, borderRadius: "50%", background: "var(--ui-muted-foreground)" },
  "& [data-part=bar]": {
    position: "absolute",
    borderRadius: 2,
    background: "var(--pstdio-fg-info)",
    opacity: 0,
    pointerEvents: "none",
  },
  "&[aria-orientation=vertical] [data-part=bar]": { width: 2, height: "100%" },
  "&[aria-orientation=horizontal] [data-part=bar]": { width: "100%", height: 2 },
  "&:hover [data-part=bar]": { opacity: 1, transition: "opacity 120ms ease 250ms" },
  "&:hover [data-part=grip]": { opacity: 0, transition: "opacity 120ms ease 250ms" },
  "&:is(:focus-visible,[data-dragging]) [data-part=bar]": { opacity: 1, transition: "none" },
  "&:is(:focus-visible,[data-dragging]) [data-part=grip]": { opacity: 0, transition: "none" },
  "&[data-disabled]::before": { pointerEvents: "none" },
});

export const split = css({
  position: "relative",
  minInlineSize: 0,
  minBlockSize: 0,
  blockSize: "100%",
  inlineSize: "100%",
  border: 0,
  borderRadius: 0,
  '& > [data-slot="resizable-panel"]': { padding: 0, overflow: "clip" },
});

export const panel = css(frame, {
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr)",
  gridTemplateRows: "minmax(0, 1fr)",
  "&[data-has-header]": { gridTemplateRows: "auto minmax(0, 1fr)" },
  '& > [data-slot="tabs"]': {
    display: "grid",
    gridTemplateRows: "auto minmax(0, 1fr)",
    minBlockSize: 0,
    minInlineSize: 0,
    '& > [data-slot="tabs-panel"]': { padding: 0, margin: 0, minBlockSize: 0, minInlineSize: 0, overflow: "clip" },
  },
  '& > [data-slot="tabs"] > [data-tab-tray]': {
    display: "flex",
    alignItems: "center",
    minInlineSize: 0,
    boxSizing: "border-box",
    blockSize: "var(--pstdio-row-height)",
    paddingInline: "var(--pstdio-space-md)",
    borderBlockEnd: border,
    gap: "var(--pstdio-space-2xs)",
    '& > [data-slot="tabs-list"]': {
      display: "flex",
      alignItems: "center",
      flex: "0 1 auto",
      minInlineSize: 0,
      justifyContent: "start",
      gap: "var(--pstdio-space-2xs)",
      margin: 0,
      padding: 0,
      borderRadius: 0,
      overflow: "auto hidden",
      overscrollBehaviorInline: "contain",
      scrollbarWidth: "none",
      background: "transparent",
      "--pstdio-tab-height": "var(--pstdio-control-height-xs)",
      "--pstdio-tab-icon-size": "var(--pstdio-space-lg)",
    },
    "& [data-closable-tab]": {
      boxSizing: "border-box",
      flex: "1 1 0",
      minInlineSize: "calc(var(--pstdio-space-xl) * 3)",
      maxInlineSize: "fit-content",
      paddingInlineEnd: "var(--pstdio-space-xs)",
    },
    "& :is([data-tab-value], [data-incoming-tab])": {
      flex: "1 1 auto",
      minInlineSize: 0,
      maxInlineSize: "var(--pstdio-tab-max-width)",
      justifyContent: "start",
      paddingInline: "var(--pstdio-space-md) var(--pstdio-space-xs)",
      "& > svg": { flex: "none" },
      "& > span": { display: "inline-flex", maxInlineSize: "8.875rem", overflow: "hidden" },
    },
    "& [data-tab-close]": {
      flex: "none",
      blockSize: "var(--pstdio-icon-size)",
      inlineSize: "var(--pstdio-icon-size)",
      minInlineSize: 0,
      minBlockSize: 0,
      padding: 0,
    },
  },
});

export const navigation = css({
  backgroundColor: "var(--pstdio-sidebar-background)",
  '& [data-slot="tree"]': { border: 0, borderRadius: 0, backgroundColor: "transparent" },
  "& .pstdio-tree": { "--pstdio-tree-leaf-inset": "var(--pstdio-space-md)" },
});
