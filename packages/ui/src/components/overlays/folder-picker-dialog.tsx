import { Button } from "@ui-sdk/react/button";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { Input, InputGroup } from "@ui-sdk/react/input";
import "./folder-picker.css";
import { ArrowUp, FolderPlus, Home, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { useUiPortalContainer, useUiScope } from "@/utils/ui-scope";
import { ActionErrorSlot } from "../primitives/action-error-slot";
import { AlertMessage } from "../primitives/alert";
import { type FolderPickerDrive, FolderPickerDriveMenu } from "./folder-picker-drive-menu";
import { FolderPickerList } from "./folder-picker-list";

export interface FolderPickerEntry {
  name: string;
  path: string;
  isDirectory: boolean;
}
export interface FolderPickerProps {
  currentPath: string;
  entries: FolderPickerEntry[];
  drives?: FolderPickerDrive[];
  isUnavailable?: boolean;
  isLoading?: boolean;
  isOpening?: boolean;
  selectionDisabled?: boolean;
  error?: string;
  onClose: () => void;
  onSelect: () => void;
  onNavigate: (path: string) => void;
  onCreateFolder: (name: string) => Promise<void>;
}

export const FolderPicker = (props: FolderPickerProps) => {
  const {
    currentPath,
    entries,
    drives = [],
    isUnavailable,
    isLoading,
    isOpening,
    selectionDisabled,
    error,
    onClose,
    onSelect,
    onNavigate,
    onCreateFolder,
  } = props;
  const surfaceActive = useUiScope()?.active ?? true;
  const [path, setPath] = useState(currentPath);
  const [previousPath, setPreviousPath] = useState(currentPath);
  const [query, setQuery] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  useEffect(() => {
    if (!surfaceActive) return;
    const toggleHidden = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.altKey) return;
      if (!(event.metaKey || event.ctrlKey) || !event.shiftKey || event.code !== "Period") return;
      event.preventDefault();
      event.stopPropagation();
      setShowHidden((visible) => !visible);
    };
    document.addEventListener("keydown", toggleHidden, true);
    return () => document.removeEventListener("keydown", toggleHidden, true);
  }, [surfaceActive]);
  const [creating, setCreating] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [saving, setSaving] = useState(false);
  if (currentPath !== previousPath) {
    setPreviousPath(currentPath);
    setPath(currentPath);
    setQuery("");
  }
  const normalizedPath = currentPath.replaceAll("\\", "/");
  const root = normalizedPath.match(/^\/\/[^/]+\/[^/]+/)?.[0] ?? normalizedPath.match(/^[a-z]:\//i)?.[0] ?? "/";
  const ancestor = normalizedPath.replace(/\/+$/, "").split("/").slice(0, -1).join("/");
  const parent = ancestor.length < root.length ? root : ancestor;
  const atRoot = normalizedPath.replace(/\/+$/, "") === root.replace(/\/+$/, "");
  const navigate = (path: string) => {
    setCreating(false);
    setFolderName("");
    onNavigate(path);
  };
  const createFolder = async () => {
    if (!folderName.trim()) return;
    setSaving(true);
    try {
      await onCreateFolder(folderName);
      setCreating(false);
      setFolderName("");
    } catch {
      /* The host displays the error. */
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <header className="folder-picker-header">
        <h2>Open project folder</h2>
      </header>
      <div className="folder-picker-body" aria-keyshortcuts="Meta+Shift+. Control+Shift+.">
        <div className="folder-picker-navigation">
          <Button
            data-size="sm"
            data-variant="outline"
            className="folder-picker-navigation-button"
            aria-label="Go to home directory"
            disabled={isLoading || isOpening || saving}
            onClick={() => navigate("~")}
          >
            <Home />
          </Button>
          <Button
            data-size="sm"
            data-variant="outline"
            className="folder-picker-navigation-button"
            aria-label="Go to parent directory"
            disabled={isLoading || isOpening || saving || atRoot || !currentPath || isUnavailable}
            onClick={() => navigate(parent)}
          >
            <ArrowUp />
          </Button>
          {drives.length > 0 && (
            <FolderPickerDriveMenu
              drives={drives}
              currentPath={currentPath}
              disabled={Boolean(isLoading || isOpening || saving)}
              onNavigate={navigate}
            />
          )}
          <Input
            className="folder-picker-path"
            data-size="sm"
            data-variant="ghost"
            title={path}
            aria-label="Folder path"
            value={path}
            onChange={(event) => setPath(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") navigate(path);
            }}
            disabled={isLoading || isOpening || saving}
          />
          {!creating && (
            <Button
              data-variant="outline"
              data-size="sm"
              disabled={!currentPath || isUnavailable || isLoading || isOpening}
              onClick={() => setCreating(true)}
            >
              <FolderPlus />
              New folder
            </Button>
          )}
        </div>
        {!creating && (
          <InputGroup className="folder-picker-filter">
            <Search aria-hidden />
            <Input
              data-size="sm"
              aria-label="Filter folders"
              placeholder="Filter folders"
              value={query}
              disabled={isUnavailable}
              onChange={(event) => setQuery(event.target.value)}
            />
          </InputGroup>
        )}
        {creating && (
          <div className="folder-picker-creation">
            <Input
              data-size="sm"
              aria-label="New folder name"
              placeholder="New folder name"
              autoFocus
              value={folderName}
              onChange={(event) => setFolderName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void createFolder();
              }}
            />
            <Button
              data-size="sm"
              data-variant="solid"
              disabled={saving || !folderName.trim()}
              aria-busy={saving}
              onClick={createFolder}
            >
              <FolderPlus />
              Create folder
            </Button>
          </div>
        )}
        {error && (
          <ActionErrorSlot>
            <AlertMessage compact status="error" title={error} />
          </ActionErrorSlot>
        )}
        <FolderPickerList
          entries={entries.filter((entry) => showHidden || !entry.name.startsWith("."))}
          query={query}
          isLoading={isLoading}
          isUnavailable={isUnavailable}
          disabled={Boolean(isLoading || isOpening || saving)}
          onNavigate={navigate}
        />
      </div>
      <footer className="folder-picker-footer">
        <Button data-size="sm" data-variant="outline" onClick={onClose} disabled={isLoading || isOpening || saving}>
          Cancel
        </Button>
        {!creating && (
          <Button
            data-size="sm"
            data-variant="solid"
            onClick={onSelect}
            aria-busy={isOpening}
            disabled={isOpening || selectionDisabled || !currentPath || isUnavailable || isLoading || saving}
          >
            Open folder
          </Button>
        )}
      </footer>
    </>
  );
};
export const FolderPickerDialog = (props: FolderPickerProps & { open: boolean }) => {
  const container = useUiPortalContainer();
  const active = useUiScope()?.active ?? true;
  return (
    <Dialog
      container={container}
      open={active && props.open}
      closeOnOutsidePress={false}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <DialogBackdrop />
      <DialogContent className="folder-picker-content" aria-label="Open project folder">
        <FolderPicker {...props} />
      </DialogContent>
    </Dialog>
  );
};
