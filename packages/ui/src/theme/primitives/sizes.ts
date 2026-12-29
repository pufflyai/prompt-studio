import { dashboardGeometry } from "./dashboard";

export const sp = {
  0: "0rem", // 0px
  25: "0.125rem", // 2px
  50: "0.25rem", // 4px
  100: "0.5rem", // 8px
  150: "0.75rem", // 12px
  200: "1rem", // 16px
  250: "1.25rem", // 20px
  300: "1.5rem", // 24px
  400: "2rem", // 32px
  500: "2.5rem", // 40px
  600: "3rem", // 48px
  700: "3.5rem", // 56px
  800: "4rem", // 64px
  900: "4.5rem", // 72px
  1000: "5rem", // 80px
  1200: "6rem", // 96px
  1600: "8rem", // 128px
  2000: "10rem", // 160px
  3000: "15rem", // 240px
  4000: "20rem", // 320px
};

export const spacing = {
  "navigation-label-offset": { value: "1px" },
  "status-widget-inset": { value: "2px" },
  "shortcut-key-gap": { value: "1px" },
  "window-tab-gap": { value: "0.4375rem" },
  "window-controls-mac": { value: "5.625rem" },
  none: { value: "0" },
  "3xs": { value: sp[25] },
  "2xs": { value: sp[50] },
  xs: { value: sp[100] },
  compact: { value: "0.625rem" },
  sm: { value: sp[150] },
  comfortable: { value: "0.875rem" },
  md: { value: sp[200] },
  lg: { value: sp[300] },
  xl: { value: sp[400] },
  "2xl": { value: sp[500] },
  "3xl": { value: sp[600] },
  "3.5xl": { value: sp[700] },
  "4xl": { value: sp[800] },
  "4.5xl": { value: sp[900] },
  "5xl": { value: sp[1600] },
  "panel-gap": { value: sp[50] },
  // Performance meter: frame-rate bars sit 1px apart.
  "performance-bar-gap": { value: "1px" },
};

export const sizes = {
  "dashboard-grid-row": { value: `${dashboardGeometry.row}px` },
  "dashboard-guide": { value: sp[50] },
  "document-content": { value: "45rem" },
  "alert-max-height": { value: "min(24rem, 50dvh)" },
  "kanban-create-editor-min": { value: "min(9rem, 40dvh)" },
  "kanban-lane-row": { value: "1.75rem" },
  "kanban-lane-list": { value: "12rem" },
  "kanban-create-editor-max": { value: "min(20rem, 40dvh)" },
  "scrollbar-thin": { value: sp[25] },
  "chat-content": { value: "46rem" },
  "palette-width": { value: "44rem" },
  "keyboard-bubble": { value: "20rem" },
  "keyboard-bubble-max": { value: "calc(100vw - 1.5rem)" },
  "keyboard-bubble-results": { value: "min(50dvh, 24rem)" },
  "palette-results-height": { value: "24rem" },
  "queue-send-now": { value: sp[250] },
  "queue-viewport": { value: "11.75rem" },
  "touch-target": { value: "2.75rem" },
  "status-dot": { value: "0.375rem" },
  "performance-bar": { value: sp[25] },
  "performance-meter": { value: "0.625rem" },
  "performance-chart": { value: "2.25rem" },
  "performance-popover": { value: "23.75rem" },
  "harness-menu": { value: "22rem" },
  "popover-panel": { value: "27.5rem" },
  "folder-picker-width": { value: "36.5rem" },
  "folder-picker-height": { value: "31rem" },
  "folder-picker-header": { value: "3.25rem" },
  "panel-gap": { value: sp[50] },
  "window-title-bar": { value: "2.75rem" },
  "window-tab": { value: "1.75rem" },
  "window-tab-close": { value: "0.8125rem" },
  "tab-min": { value: sp[600] },
  "tab-label-max": { value: "8.875rem" },
  "window-tab-min": { value: sp[800] },
  "mobile-titlebar": { value: "3.25rem" },
  "collection-row": { value: "2.125rem" },
  "drop-indicator": { value: sp[25] },
  "tree-empty-drop-zone": { value: "1.75rem" },
  "filter-pill": { value: sp[300] },
  "filter-picker-height": { value: "30rem" },
  "icon-2xs": { value: sp[150] },
  "icon-xs": { value: "0.875rem" },
  "icon-sm": { value: sp[200] },
  "icon-md": { value: sp[250] },
  "tag-color-dot": { value: sp[250] },
  "tag-icon-cell": { value: "1.75rem" },
  "tag-picker": { value: "18rem" },
  "tag-picker-color-only": { value: "13.75rem" },
  "tag-swatch": { value: "1.625rem" },
  "tag-swatch-dot": { value: "0.625rem" },
  "tag-editor-row": { value: sp[500] },
  "tag-editor-add-row": { value: "2.25rem" },
  "tag-editor-lead": { value: sp[600] },
  "tag-editor-commands": { value: "11.875rem" },
  "tag-editor-trailing": { value: "1.625rem" },
  "segmented-control-sm": { value: "1.75rem" },
  "segmented-control-xs": { value: sp[300] },
  "segmented-control-item-sm": { value: sp[300] },
  "segmented-control-item-xs": { value: sp[250] },
  "tag-action-menu": { value: sp[2000] },
  "view-bar": { value: sp[500] },
  "view-subheader": { value: sp[500] },
};

export const borderWidths = {
  liveOutline: { value: "2px" },
  liveHighlight: { value: "4px" },
  selection: { value: "0.09375rem" },
};

export const radii = {
  none: { value: "0" },
  "2xs": { value: sp[25] },
  xs: { value: sp[50] },
  compact: { value: "0.375rem" },
  sm: { value: sp[100] },
  md: { value: sp[150] },
  lg: { value: sp[200] },
  xl: { value: sp[400] },
  // A length, not a percentage: 100% draws an ellipse on anything that is not square.
  full: { value: "9999px" },
  pill: { value: "9999px" },
};
