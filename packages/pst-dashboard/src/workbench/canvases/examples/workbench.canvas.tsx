import { frame, variants } from "../example-frame";
import * as SidePanelExamples from "./side-panel/side-panel.examples";
import * as TerminalThemeExamples from "./terminal-theme.examples";
import * as WorkbenchExamples from "./workbench.examples";

export default { title: "Product/Reference/Workbench" };

export const PageComposition = {
  name: "Pages and views",
  fullscreen: true,
  ...variants(WorkbenchExamples.default, {
    "Page composition": WorkbenchExamples.PageComposition,
    "Hello world": WorkbenchExamples.HelloWorld,
    "Artifacts webview": WorkbenchExamples.ArtifactsWebview,
    "Kanban renderer": WorkbenchExamples.KanbanRenderer,
    "File renderer": WorkbenchExamples.FileRenderer,
    "File renderer load error": WorkbenchExamples.FileRendererLoadError,
  }),
};

export const RegionMap = {
  name: "Layout and preferences",
  fullscreen: true,
  ...variants(WorkbenchExamples.default, {
    "Region map": WorkbenchExamples.RegionMap,
    "Layout scope": WorkbenchExamples.LayoutScope,
    "Preference schemas": WorkbenchExamples.PreferenceSchemas,
    "Host terminal": WorkbenchExamples.HostTerminal,
  }),
};

export const AttachedOnly = {
  name: "Side panel",
  fullscreen: true,
  ...variants(SidePanelExamples.default, {
    "Attached only": SidePanelExamples.AttachedOnly,
    Floating: SidePanelExamples.Floating,
    "Empty shell": SidePanelExamples.EmptyShell,
  }),
};

export const ThemeChangesKeepSession = {
  name: "Theme changes keep session",
  fullscreen: true,
  ...frame(TerminalThemeExamples.default, TerminalThemeExamples.ThemeChangesKeepSession),
};
