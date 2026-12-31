import { frame, variants } from "../../../workbench/public/canvas";
import * as ExtensionActionFeedbackExamples from "./extension-action-feedback.examples";
import * as ExtensionFolderDropZoneExamples from "./extension-folder-drop-zone.examples";
import * as ExtensionReplacementConfirmationExamples from "./extension-replacement-confirmation.examples";

export default { title: "Product/Settings/Extensions/Installation" };

export const Idle = {
  name: "Folder install",
  ...variants(ExtensionFolderDropZoneExamples.default, {
    Idle: ExtensionFolderDropZoneExamples.Idle,
    "Drag over": ExtensionFolderDropZoneExamples.DragOver,
    Uploading: ExtensionFolderDropZoneExamples.Uploading,
    "Drop only": ExtensionFolderDropZoneExamples.DropOnly,
    "Folder failed": ExtensionFolderDropZoneExamples.FolderFailed,
  }),
};

export const UpgradeFeedback = {
  name: "Action feedback",
  ...variants(ExtensionActionFeedbackExamples.default, {
    "Upgrade feedback": ExtensionActionFeedbackExamples.UpgradeFeedback,
    "Install outcome unconfirmed": ExtensionActionFeedbackExamples.InstallOutcomeUnconfirmed,
  }),
};

export const ExistingExtension = {
  name: "Existing extension",
  ...frame(
    ExtensionReplacementConfirmationExamples.default,
    ExtensionReplacementConfirmationExamples.ExistingExtension,
  ),
};
