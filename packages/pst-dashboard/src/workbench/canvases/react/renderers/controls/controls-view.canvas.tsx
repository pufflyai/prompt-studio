import { frame, variants } from "../../../example-frame";
import * as ActionBarExamples from "../../action-bar/action-bar.examples";
import * as ViewPageParamsExamples from "../view-page-params.examples";
import * as ViewToolbarActionsExamples from "../view-toolbar-actions.examples";
import * as ControlsViewExamples from "./controls-view.examples";
import * as HarnessControlExamples from "./harness-control.examples";

export default { title: "Product/Workbench/Views/Actions and controls" };

export const ApplyResetAndRefresh = {
  name: "Apply drafts",
  ...variants(ControlsViewExamples.default, {
    "Apply reset and refresh": ControlsViewExamples.ApplyResetAndRefresh,
    "Immediate changes": ControlsViewExamples.ImmediateChanges,
  }),
};

export const ResetFailure = {
  name: "Reset failure",
  ...frame(ControlsViewExamples.default, ControlsViewExamples.ResetFailure),
};

export const Editable = {
  name: "Research agent",
  ...variants(HarnessControlExamples.default, {
    Editable: HarnessControlExamples.Editable,
    "Read only": HarnessControlExamples.ReadOnly,
  }),
};

export const DeviceExport = {
  name: "View actions",
  ...frame(ActionBarExamples.default, ActionBarExamples.DeviceExport),
};

export const ToolsAndDocumentMenu = {
  name: "Tools and document menu",
  ...frame(ActionBarExamples.default, ActionBarExamples.ToolsAndDocumentMenu),
};

export const IndependentPageContext = {
  name: "Page context",
  ...frame(ViewPageParamsExamples.default, ViewPageParamsExamples.IndependentPageContext),
};

export const VisibleActions = {
  name: "Toolbar actions",
  ...variants(ViewToolbarActionsExamples.default, {
    "Visible actions": ViewToolbarActionsExamples.VisibleActions,
    "No actions": ViewToolbarActionsExamples.NoActions,
    "Hidden actions": ViewToolbarActionsExamples.HiddenActions,
  }),
};
