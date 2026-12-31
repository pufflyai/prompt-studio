import { frame, variants } from "../../../workbench/public/canvas";
import * as BrowserAppHeaderExamples from "./browser-app-header.examples";
import * as CloudProjectFolderFieldExamples from "./cloud-project-folder-field.examples";
import * as DesktopAppHeaderExamples from "./desktop-app-header.examples";
import * as ProjectFolderChoiceExamples from "./project-folder-choice.examples";

export default { title: "Product/Projects/Opening a project" };

export const CloneRemote = {
  name: "Project folder",
  ...variants(ProjectFolderChoiceExamples.default, {
    "Clone remote": ProjectFolderChoiceExamples.CloneRemote,
    "Use existing folder": ProjectFolderChoiceExamples.UseExistingFolder,
    "No git remote": ProjectFolderChoiceExamples.NoGitRemote,
    "Clone failed": ProjectFolderChoiceExamples.CloneFailed,
  }),
};

export const DefaultFolder = {
  name: "Cloud project folder",
  ...variants(CloudProjectFolderFieldExamples.default, {
    "Default folder": CloudProjectFolderFieldExamples.DefaultFolder,
    "Browsed location": CloudProjectFolderFieldExamples.BrowsedLocation,
    Disabled: CloudProjectFolderFieldExamples.Disabled,
  }),
};

export const AppAndPageHeaders = {
  name: "App and page headers",
  fullscreen: true,
  ...frame(BrowserAppHeaderExamples.default, BrowserAppHeaderExamples.AppAndPageHeaders),
};

export const ProjectRecovery = {
  name: "Project recovery",
  fullscreen: true,
  ...frame(DesktopAppHeaderExamples.default, DesktopAppHeaderExamples.ProjectRecovery),
};

export const WindowControlsOverlay = {
  name: "Window controls overlay",
  fullscreen: true,
  ...frame(DesktopAppHeaderExamples.default, DesktopAppHeaderExamples.WindowControlsOverlay),
};
