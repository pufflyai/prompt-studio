import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { folderPickerStates } from "./folder-picker/folder-picker-dialog";
import { FolderPickerWindowsExamples } from "./folder-picker/folder-picker-windows";

export default {
  title: "Design system/Gallery/Folder picker",
  description:
    "Open a project in an existing folder or create a folder first. Each state is its own frame, so drafts stay isolated. Hidden folders start hidden; press Cmd/Ctrl+Shift+. to toggle them.",
} satisfies CanvasMeta;

export const Folders = {
  render: () => <Gallery title="Folders" example={folderPickerStates.Folders} />,
} satisfies CanvasFrame;

export const Empty = {
  render: () => <Gallery title="Empty" example={folderPickerStates.Empty} />,
} satisfies CanvasFrame;

export const Loading = {
  render: () => <Gallery title="Loading" example={folderPickerStates.Loading} />,
} satisfies CanvasFrame;

export const TypedPathAfterLoading = {
  render: () => <Gallery title="Typed path after loading" example={folderPickerStates.TypedPathAfterLoading} />,
} satisfies CanvasFrame;

export const Opening = {
  render: () => <Gallery title="Opening" example={folderPickerStates.Opening} />,
} satisfies CanvasFrame;

export const CreationCollision = {
  render: () => <Gallery title="Creation collision" example={folderPickerStates.CreationCollision} />,
} satisfies CanvasFrame;

export const PermissionError = {
  render: () => <Gallery title="Permission error" example={folderPickerStates.PermissionError} />,
} satisfies CanvasFrame;

export const WindowsDriveRoot = {
  render: () => <Gallery title="Windows drive root" example={folderPickerStates.WindowsDriveRoot} />,
} satisfies CanvasFrame;

export const NetworkShareRoot = {
  render: () => <Gallery title="Network share root" example={folderPickerStates.NetworkShareRoot} />,
} satisfies CanvasFrame;

export const CreateFolderEmpty = {
  render: () => <Gallery title="Create folder empty" example={folderPickerStates.CreateFolderEmpty} />,
} satisfies CanvasFrame;

export const CreateFolderNamed = {
  render: () => <Gallery title="Create folder named" example={folderPickerStates.CreateFolderNamed} />,
} satisfies CanvasFrame;

export const HiddenFolders = {
  render: () => <Gallery title="Hidden folders" example={folderPickerStates.HiddenFolders} />,
} satisfies CanvasFrame;

export const Windows = {
  name: "Windows paths",
  description:
    "Windows drives come from the runtime host. Selection only navigates; Open folder confirms. Matches Pencil frame XuQrP. Unix runtimes supply no drives. UNC paths leave the drive unselected.",
  render: () => <Gallery title="Windows paths" example={FolderPickerWindowsExamples} />,
} satisfies CanvasFrame;
