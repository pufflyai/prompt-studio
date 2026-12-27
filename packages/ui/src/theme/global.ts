import { chatMessageRowLayoutCss } from "./chat-message-row-layout";
import { themeGeometryGlobalCss } from "./geometry";
import { scrollbarTokens } from "./scrollbar-tokens";

// `ScrollArea` draws its own rail. An element that scrolls without it gets a native one of the same size and color.
const nativeScrollbarCss = {
  "*::-webkit-scrollbar": { width: scrollbarTokens.size, height: scrollbarTokens.size },
  "*::-webkit-scrollbar-track, *::-webkit-scrollbar-corner": { background: "transparent" },
  "*::-webkit-scrollbar-thumb": { background: scrollbarTokens.thumb, borderRadius: scrollbarTokens.radius },
  "*::-webkit-scrollbar-thumb:hover, *::-webkit-scrollbar-thumb:active": { background: scrollbarTokens.thumbHover },
  "@supports not selector(::-webkit-scrollbar)": {
    "*": { scrollbarWidth: "thin", scrollbarColor: `{colors.${scrollbarTokens.thumb}} transparent` },
  },
};

export const globalCss = {
  // Only Markdown editors paint these ranges. Universal highlights tax every workbench style change.
  "[data-markdown-editor] ::highlight(markdown-find)": { backgroundColor: "bg.warning", color: "fg" },
  "[data-markdown-editor] ::highlight(markdown-annotation)": {
    backgroundColor: "bg.accent-primary.medium",
    color: "text.selectable.primary",
  },
  "[data-markdown-editor] ::highlight(markdown-find-active)": {
    backgroundColor: "bg.accent-primary.default",
    color: "blacks.800",
  },
  ...nativeScrollbarCss,
  ...chatMessageRowLayoutCss,
  ...themeGeometryGlobalCss,
  "@property --split-size": { syntax: '"<length>"', inherits: "true", initialValue: "0px" },
  "@keyframes text-chunk": { from: { opacity: 0 }, to: { opacity: 1 } },
  // Sidenav levels: a deeper level arrives from the end edge, the outer one returns from the start edge.
  "@keyframes sidenav-level-enter": {
    from: { opacity: 0, transform: "translateX(calc(var(--sidenav-level-sign, 1) * {spacing.xl}))" },
  },
  "@keyframes sidenav-level-leave": {
    from: { opacity: 0, transform: "translateX(calc(var(--sidenav-level-sign, 1) * -1 * {spacing.xl}))" },
  },
  // Selection colors inherit through the highlight tree. Restate them at nested theme boundaries.
  ":root::selection, [data-theme]::selection, .light::selection, .dark::selection": {
    bg: "bg.accent-secondary.blue-medium",
    color: "text.selection",
  },

  ":root": {
    "--focus-border": "border.accent-light",
    "--separator-border": "transparent !important",
  },

  ":root:has([data-window-title-bar])": {
    // Portalled toasts must clear the native window's draggable title bar.
    "--pstdio-toast-top-offset": "calc({sizes.window-title-bar} + {spacing.md})",
  },

  html: {
    height: "100%",
    width: "100%",
    overflow: "hidden",
  },

  hr: {
    borderColor: "border.subtle",
  },

  body: {
    height: "100%",
    width: "100%",
    fontFamily: "body",
    fontWeight: "regular",
    fontSize: "md",
    bg: "bg",
    color: "fg",
    borderColor: "border",
    overflow: "hidden",
  },

  "#root": {
    height: "100%",
    width: "100%",
    display: "flex",
  },

  ".sash": {
    zIndex: "docked",
  },

  "@keyframes message-fade-in": {
    from: { opacity: 0, transform: "translateY(4px)" },
    to: { opacity: 1, transform: "translateY(0)" },
  },

  "@media (min-width: 2560px)": {
    html: { fontSize: "1.25rem" },
  },

  "@media (min-width: 3840px)": {
    html: { fontSize: "1.5rem" },
  },
};
