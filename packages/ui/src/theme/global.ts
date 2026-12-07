export const globalCss = {
  "*::selection": {
    bg: {
      base: "bg.accent-secondary.blue-medium",
      _dark: "bg.accent-secondary.blue-medium",
    },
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

  "@media (min-width: 2560px)": {
    html: { fontSize: "1.25rem" },
  },

  "@media (min-width: 3840px)": {
    html: { fontSize: "1.5rem" },
  },
};
