import type { FilesystemDrive } from "@pstdio/sdk/client";
import { FolderPickerDialog as FolderPickerDialogUI, FolderPicker as FolderPickerUI } from "@pstdio/ui";
import type { ComponentProps } from "react";
import { useEffect, useState } from "react";
import { createDirectory, type DirectoryListResponse, listDirectory, listDrives } from "./file-system-api";

interface FolderPickerProps {
  onSelect: (path: string) => Promise<void>;
  onClose: () => void;
  isOpening?: boolean;
  selectionDisabled?: boolean;
  initialPath?: string;
  error?: string;
}
const useFolderPicker = (props: FolderPickerProps): ComponentProps<typeof FolderPickerUI> => {
  const [navigation, setNavigation] = useState({ path: props.initialPath ?? "~" });
  const setPath = (path: string) => setNavigation({ path });
  const [listing, setListing] = useState<DirectoryListResponse>();
  const [drives, setDrives] = useState<FilesystemDrive[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    listDrives()
      .then((result) => {
        if (!cancelled) setDrives(result.drives);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    setListing(undefined);
    listDirectory(navigation.path)
      .then((result) => {
        if (!cancelled) setListing(result);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [navigation]);
  const currentPath = listing?.currentPath ?? (navigation.path === "~" ? "" : navigation.path);
  const createFolder = async (name: string) => {
    setError("");
    try {
      const result = await createDirectory(currentPath, name);
      setPath(result.path);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      throw err;
    }
  };
  return {
    currentPath,
    entries: listing?.entries ?? [],
    drives,
    isUnavailable: !listing && !loading,
    isLoading: loading,
    isOpening: props.isOpening,
    selectionDisabled: props.selectionDisabled,
    error: error || props.error,
    onClose: props.onClose,
    onSelect: () => {
      void props.onSelect(currentPath);
    },
    onNavigate: setPath,
    onCreateFolder: createFolder,
  };
};
export const FolderPicker = (props: FolderPickerProps) => <FolderPickerUI {...useFolderPicker(props)} />;

export const FolderPickerDialog = (props: FolderPickerProps) => (
  <FolderPickerDialogUI open {...useFolderPicker(props)} />
);
