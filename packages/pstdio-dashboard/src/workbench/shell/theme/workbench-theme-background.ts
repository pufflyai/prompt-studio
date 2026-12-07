import type { WorkbenchRegion } from "../../model";

export const workbenchBackgrounds = {
  sidenav: "var(--pstdio-sidebar-background)",
  main: "var(--pstdio-editor-background)",
  widget: "var(--pstdio-widget-background)",
} as const;

const workbenchRegionBackgrounds = {
  nav: workbenchBackgrounds.main,
  activity: "transparent",
  sidenav: workbenchBackgrounds.sidenav,
  "main-header": workbenchBackgrounds.main,
  "main-left-menu": workbenchBackgrounds.main,
  main: workbenchBackgrounds.main,
  "main-right-menu": workbenchBackgrounds.main,
  "main-bottom-menu": workbenchBackgrounds.main,
  "secondary-header": workbenchBackgrounds.main,
  "secondary-left-menu": workbenchBackgrounds.main,
  secondary: workbenchBackgrounds.main,
  "secondary-right-menu": workbenchBackgrounds.main,
  "secondary-bottom-menu": workbenchBackgrounds.main,
  status: workbenchBackgrounds.main,
  overlay: workbenchBackgrounds.main,
  "side-header": workbenchBackgrounds.main,
  "side-left-menu": workbenchBackgrounds.main,
  side: workbenchBackgrounds.main,
  "side-right-menu": workbenchBackgrounds.main,
  "side-bottom-menu": workbenchBackgrounds.main,
} as const satisfies Record<WorkbenchRegion, string>;

export const workbenchCommandPaletteBackground = workbenchBackgrounds.widget;

export const getWorkbenchRegionBackground = (region: WorkbenchRegion) => workbenchRegionBackgrounds[region];
