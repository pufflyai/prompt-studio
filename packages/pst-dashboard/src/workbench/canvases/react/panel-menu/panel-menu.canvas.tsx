import { frame, variants } from "../../example-frame";
import * as PanelHeaderVisibilityExamples from "../region/panel-header-visibility.examples";
import * as PanelPolicyExamples from "../region/panel-policy.examples";
import * as PageMenuHeaderExamples from "./page-menu-header.examples";
import * as PanelMenuExamples from "./panel-menu.examples";

export default { title: "Product/Workbench/Panels/Headers and menus" };

export const ReopenAttached = {
  name: "Panel menus",
  fullscreen: true,
  ...variants(PanelMenuExamples.default, {
    "Reopen attached": PanelMenuExamples.ReopenAttached,
    "Floating when narrow": PanelMenuExamples.FloatingWhenNarrow,
    "Floating embedded content": PanelMenuExamples.FloatingEmbeddedContent,
    "Floating tall content": PanelMenuExamples.FloatingTallContent,
    "One menu fits": PanelMenuExamples.OneMenuFits,
    "Floating peek keeps attached menu": PanelMenuExamples.FloatingPeekKeepsAttachedMenu,
    "Floating peek keeps open preference": PanelMenuExamples.FloatingPeekKeepsOpenPreference,
  }),
};

export const BothMenusAttached = {
  name: "Both menus attached",
  fullscreen: true,
  ...frame(PanelMenuExamples.default, PanelMenuExamples.BothMenusAttached),
};

export const WithClosedViewMenu = {
  name: "Page menu",
  fullscreen: true,
  ...variants(PageMenuHeaderExamples.default, {
    "With closed view menu": PageMenuHeaderExamples.WithClosedViewMenu,
    "Without view menus": PageMenuHeaderExamples.WithoutViewMenus,
  }),
};

export const SingleAvailableFixedPanel = {
  name: "Panel header visibility",
  fullscreen: true,
  ...variants(PanelHeaderVisibilityExamples.default, {
    "Single available fixed panel": PanelHeaderVisibilityExamples.SingleAvailableFixedPanel,
    "Multiple available fixed panels": PanelHeaderVisibilityExamples.MultipleAvailableFixedPanels,
    "Collapsed menu with tab": PanelHeaderVisibilityExamples.CollapsedMenuWithTab,
    "Header action without tabs": PanelHeaderVisibilityExamples.HeaderActionWithoutTabs,
    "Header action for panel resource": PanelHeaderVisibilityExamples.HeaderActionForPanelResource,
    "Single page header": PanelHeaderVisibilityExamples.SinglePageHeader,
  }),
};

export const SharedControls = {
  name: "Panel policy",
  fullscreen: true,
  ...variants(PanelPolicyExamples.default, {
    "Shared controls": PanelPolicyExamples.SharedControls,
    "Hidden headers": PanelPolicyExamples.HiddenHeaders,
    "Restricted panels": PanelPolicyExamples.RestrictedPanels,
    "Legacy headers": PanelPolicyExamples.LegacyHeaders,
    "Floating header": PanelPolicyExamples.FloatingHeader,
  }),
};
