import { frame, variants } from "../../example-frame";
import * as RendererConnectionRecoveryExamples from "./renderer-connection-recovery.examples";
import * as RendererReadContinuityExamples from "./renderer-read-continuity.examples";
import * as RendererReadNoticeExamples from "./renderer-read-notice.examples";
import * as RendererRebindingExamples from "./renderer-rebinding.examples";

export default { title: "Product/Workbench/Views/Loading and recovery" };

export const RetainedContent = {
  name: "Retained content",
  ...frame(RendererReadNoticeExamples.default, RendererReadNoticeExamples.RetainedContent),
};

export const InitialFailure = {
  name: "Initial failure",
  ...frame(RendererReadNoticeExamples.default, RendererReadNoticeExamples.InitialFailure),
};

export const InitialConnectionFailure = {
  name: "Connection failure",
  ...frame(RendererConnectionRecoveryExamples.default, RendererConnectionRecoveryExamples.InitialConnectionFailure),
};

export const RefreshBeforeCompletion = {
  name: "Refresh during loading",
  fullscreen: true,
  ...frame(RendererReadContinuityExamples.default, RendererReadContinuityExamples.RefreshBeforeCompletion),
};

export const ControlsResourceChange = {
  name: "Switch resources",
  ...variants(RendererRebindingExamples.default, {
    "Controls resource change": RendererRebindingExamples.ControlsResourceChange,
    "File contribution change": RendererRebindingExamples.FileContributionChange,
    "Kanban view change": RendererRebindingExamples.KanbanViewChange,
  }),
};
