import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { type ComponentProps, useLayoutEffect, useState } from "react";
import { FolderPickerDialog } from "@/components/overlays/folder-picker-dialog";
import { createExampleFrames } from "../../create-examples";

// Navigation and new folders change the example's own listing; choosing a folder ends the example.
const InteractiveFolderPicker = (props: ComponentProps<typeof FolderPickerDialog>) => {
  const [listing, setListing] = useState({ currentPath: props.currentPath, entries: props.entries });
  const [open, setOpen] = useState(props.open);
  const [chosen, setChosen] = useState(false);
  if (chosen) return <p role="status">Example closed. Reset the frame to try it again.</p>;
  return (
    <FolderPickerDialog
      {...props}
      {...listing}
      open={open}
      onClose={() => setOpen(false)}
      onSelect={() => setChosen(true)}
      onNavigate={(currentPath) => setListing((current) => ({ ...current, currentPath }))}
      onCreateFolder={async (name) =>
        setListing((current) => ({
          ...current,
          entries: [
            ...current.entries,
            { name, path: `${current.currentPath.replace(/\/$/, "")}/${name}`, isDirectory: true },
          ],
        }))
      }
    />
  );
};

const meta = {
  component: FolderPickerDialog,
  args: {
    open: true,
    currentPath: "/Users/alex/Documents",
    entries: [".research", "1234", "Drafts", "研究"].map((name) => ({
      name,
      path: `/Users/alex/Documents/${name}`,
      isDirectory: true,
    })),
    onClose: () => {},
    onSelect: () => {},
    onNavigate: () => {},
    onCreateFolder: async () => {},
  },
  render: (args) => <InteractiveFolderPicker {...args} />,
} satisfies CanvasMeta<typeof FolderPickerDialog>;
type Story = CanvasFrame<typeof meta>;
export const Folders: Story = {
  id: "overlays-folderpickerdialog--folders",
};
export const Empty: Story = {
  id: "overlays-folderpickerdialog--empty",
  args: { entries: [] },
};
export const Loading: Story = {
  id: "overlays-folderpickerdialog--loading",
  args: { isLoading: true },
};
const DelayedDirectoryList = (props: ComponentProps<typeof FolderPickerDialog>) => {
  const [listing, setListing] = useState({ currentPath: "", isLoading: true });
  useLayoutEffect(() => {
    const completeListing = () => setListing({ currentPath: "/Users/alex/Documents", isLoading: false });
    document.addEventListener("folder-picker-list-loaded", completeListing, { once: true });
    return () => document.removeEventListener("folder-picker-list-loaded", completeListing);
  }, []);
  return <FolderPickerDialog {...props} {...listing} />;
};
export const TypedPathAfterLoading: Story = {
  id: "overlays-folderpickerdialog--typed-path-after-loading",
  render: (args) => <DelayedDirectoryList {...args} />,
};
export const Opening: Story = {
  id: "overlays-folderpickerdialog--opening",
  args: { isOpening: true },
};
export const CreationCollision: Story = {
  id: "overlays-folderpickerdialog--creation-collision",
  args: { error: "A folder with that name already exists." },
};
export const PermissionError: Story = {
  id: "overlays-folderpickerdialog--permission-error",
  args: { error: "Permission denied while opening this folder." },
};
export const WindowsDriveRoot: Story = {
  id: "overlays-folderpickerdialog--windows-drive-root",
  args: { currentPath: "C:\\", entries: [] },
};
export const NetworkShareRoot: Story = {
  id: "overlays-folderpickerdialog--network-share-root",
  args: { currentPath: "\\\\server\\share", entries: [] },
};
export const CreateFolderEmpty: Story = {
  id: "overlays-folderpickerdialog--create-folder-empty",
};
export const CreateFolderNamed: Story = {
  id: "overlays-folderpickerdialog--create-folder-named",
};
export const HiddenFolders: Story = {
  id: "overlays-folderpickerdialog--hidden-folders",
};

const states = {
  Folders,
  Empty,
  Loading,
  TypedPathAfterLoading,
  Opening,
  CreationCollision,
  PermissionError,
  WindowsDriveRoot,
  NetworkShareRoot,
  CreateFolderEmpty,
  CreateFolderNamed,
  HiddenFolders,
};

// Each state renders in its own canvas frame, so a draft in one never reaches its siblings.
export const folderPickerStates = createExampleFrames(meta, states);
