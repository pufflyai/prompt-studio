import * as ProjectSetupStatusExamples from "../../../shared/projects/project-setup-status.examples";
import { frame, variants } from "../../../workbench/public/canvas";
import * as ExtensionTreeWorkspaceDiffStatusExamples from "../../extensions/extension-tree-workspace-diff-status.examples";
import * as ProjectPickerRowsExamples from "./project-picker-rows.examples";
import * as ProjectSelectionExamples from "./project-selection.examples";

export default { title: "Product/Projects/Project picker" };

export const Mac = {
  name: "Project picker",
  fullscreen: true,
  ...variants(ProjectSelectionExamples.default, {
    Mac: ProjectSelectionExamples.Mac,
    Windows: ProjectSelectionExamples.Windows,
  }),
};

export const Browser = {
  name: "Browser",
  fullscreen: true,
  ...frame(ProjectSelectionExamples.default, ProjectSelectionExamples.Browser),
};

export const NotOnThisDeviceYet = {
  name: "Project picker rows",
  ...variants(ProjectPickerRowsExamples.default, {
    "Not on this device yet": ProjectPickerRowsExamples.NotOnThisDeviceYet,
    "Waiting to download": ProjectPickerRowsExamples.WaitingToDownload,
    "Ready without folder": ProjectPickerRowsExamples.ReadyWithoutFolder,
    "Needs attention": ProjectPickerRowsExamples.NeedsAttention,
    "Signed out": ProjectPickerRowsExamples.SignedOut,
    "Cloud project copies": ProjectPickerRowsExamples.CloudProjectCopies,
  }),
};

export const MissingGit = {
  name: "Project setup status",
  ...variants(ProjectSetupStatusExamples.default, {
    "Missing git": ProjectSetupStatusExamples.MissingGit,
    Retrying: ProjectSetupStatusExamples.Retrying,
    "Folder not writable": ProjectSetupStatusExamples.FolderNotWritable,
    "Provider pending": ProjectSetupStatusExamples.ProviderPending,
  }),
};

export const RetryFailure = {
  name: "Retry failure",
  ...frame(ProjectSetupStatusExamples.default, ProjectSetupStatusExamples.RetryFailure),
};

export const Changes = {
  name: "Workspace changes",
  ...frame(ExtensionTreeWorkspaceDiffStatusExamples.default, ExtensionTreeWorkspaceDiffStatusExamples.Changes),
};
