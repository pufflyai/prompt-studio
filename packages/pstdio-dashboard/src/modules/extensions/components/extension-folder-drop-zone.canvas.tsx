import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ExtensionFolderDropZone } from "./extension-folder-drop-zone";

const meta: CanvasMeta<typeof ExtensionFolderDropZone> = {
  title: "Product/Settings/Extensions/Folder install",
  component: ExtensionFolderDropZone,
  args: { onDropFolder: () => {}, installMenu: { onFolder: () => {}, onGitHub: () => {} } },
};
export default meta;
type Story = CanvasFrame<typeof ExtensionFolderDropZone>;
export const Idle: Story = {
  id: "projectsettings-extensionfolderdropzone--idle",
};
// Files dragged over the zone highlight it until they are dropped or leave.
export const DragOver: Story = {
  id: "projectsettings-extensionfolderdropzone--drag-over",
};
export const Uploading: Story = {
  id: "projectsettings-extensionfolderdropzone--uploading",
  args: { addingLabel: "Adding my-extension…" },
};
// Without the install menu, only dropping is offered.
export const DropOnly: Story = {
  id: "projectsettings-extensionfolderdropzone--drop-only",
  args: { installMenu: undefined },
};
// A failed install or link opens beside Install extension until it is dismissed.
export const FolderFailed: Story = {
  id: "projectsettings-extensionfolderdropzone--folder-failed",
  args: {
    error: {
      status: "error",
      label: "Could not link the shared folder",
      error: "This folder is not an extension. Choose the folder that holds its package.json.",
    },
    onDismissError: () => {},
    onRetryError: () => {},
  },
};
