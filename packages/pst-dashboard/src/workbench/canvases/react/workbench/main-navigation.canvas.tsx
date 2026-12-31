import { frame, variants } from "../../example-frame";
import * as OverlayNavigationExamples from "../region/overlay-navigation.examples";
import * as SessionNavigationExamples from "../region/session-navigation.examples";
import * as TreeViewportExamples from "../region/tree-viewport.examples";
import * as MainNavigationExamples from "./main-navigation.examples";
import * as PendingExtensionPropsExamples from "./pending-extension-props.examples";
import * as PreviewLoadReturnExamples from "./preview-load-return.examples";
import * as ProjectSwitchExamples from "./project-switch.examples";

export default { title: "Product/Workbench/Navigation/Pages and projects" };

export const MainAboveBottom = {
  name: "Panel order",
  fullscreen: true,
  ...variants(MainNavigationExamples.default, {
    "Main above bottom": MainNavigationExamples.MainAboveBottom,
    "Main below bottom": MainNavigationExamples.MainBelowBottom,
    "Main below bottom dark": MainNavigationExamples.MainBelowBottomDark,
  }),
};

export const SidenavLevelTransition = {
  name: "Sidenav level transition",
  fullscreen: true,
  ...frame(MainNavigationExamples.default, MainNavigationExamples.SidenavLevelTransition),
};

export const DuringMount = {
  name: "Changes during startup",
  fullscreen: true,
  ...frame(PendingExtensionPropsExamples.default, PendingExtensionPropsExamples.DuringMount),
};

export const LoadingPreviewReturn = {
  name: "Return to a preview",
  fullscreen: true,
  ...frame(PreviewLoadReturnExamples.default, PreviewLoadReturnExamples.LoadingPreviewReturn),
};

export const KeepsShellMounted = {
  name: "Switch projects",
  fullscreen: true,
  ...frame(ProjectSwitchExamples.default, ProjectSwitchExamples.KeepsShellMounted),
};

export const Navigation = {
  name: "Dismiss overlays",
  fullscreen: true,
  ...frame(OverlayNavigationExamples.default, OverlayNavigationExamples.Navigation),
};

export const ComposerWithResources = {
  name: "Compose with resources",
  fullscreen: true,
  ...frame(SessionNavigationExamples.default, SessionNavigationExamples.ComposerWithResources),
};

export const Interactive = {
  name: "Session navigation",
  fullscreen: true,
  ...frame(SessionNavigationExamples.default, SessionNavigationExamples.Interactive),
};

export const InPanelMenu = {
  name: "Tree placement",
  fullscreen: true,
  ...variants(TreeViewportExamples.default, {
    "In panel menu": TreeViewportExamples.InPanelMenu,
    "In main panel": TreeViewportExamples.InMainPanel,
  }),
};
