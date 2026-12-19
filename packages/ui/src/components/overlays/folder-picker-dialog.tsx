import { Box, Button, Input, InputGroup, useSlotRecipe } from "@chakra-ui/react";
import { ArrowUp, FolderPlus, Home, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { ScopedDialog as Dialog } from "@/utils/scoped-overlays";
import { useUiScope } from "@/utils/ui-scope";
import { ActionErrorSlot } from "../primitives/action-error-slot";
import { AlertMessage } from "../primitives/alert";
import { Tooltip } from "../primitives/tooltip";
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
  /** Defaults to "Open project folder". */
  title?: string;
  /** Defaults to "Open folder". */
  selectLabel?: string;
  /** A second way to use the current folder, shown as an outline button before the main one. */
  alternateSelect?: { label: string; tooltip?: string; onSelect: () => void };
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
    title = "Open project folder",
    selectLabel = "Open folder",
    alternateSelect,
  } = props;
  const surfaceActive = useUiScope()?.active ?? true;
  const styles = useSlotRecipe({ key: "folderPicker" })({});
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
      <Dialog.Header css={styles.header}>
        <Dialog.Title>{title}</Dialog.Title>
      </Dialog.Header>
      <Dialog.Body position="relative" css={styles.body} aria-keyshortcuts="Meta+Shift+. Control+Shift+.">
        <Box css={styles.navigation}>
          <Button
            size="sm"
            variant="outline"
            css={styles.navigationButton}
            aria-label="Go to home directory"
            disabled={isLoading || isOpening || saving}
            onClick={() => navigate("~")}
          >
            <Home />
          </Button>
          <Button
            size="sm"
            variant="outline"
            css={styles.navigationButton}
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
            css={styles.path}
            size="sm"
            variant="borderless"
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
              variant="outline"
              size="sm"
              disabled={!currentPath || isUnavailable || isLoading || isOpening}
              onClick={() => setCreating(true)}
            >
              <FolderPlus />
              New folder
            </Button>
          )}
        </Box>
        {!creating && (
          <InputGroup css={styles.filter} startElement={<Search />}>
            <Input
              size="sm"
              aria-label="Filter folders"
              placeholder="Filter folders"
              value={query}
              disabled={isUnavailable}
              onChange={(event) => setQuery(event.target.value)}
            />
          </InputGroup>
        )}
        {creating && (
          <Box css={styles.creation}>
            <Input
              size="sm"
              aria-label="New folder name"
              placeholder="New folder name"
              autoFocus
              value={folderName}
              onChange={(event) => setFolderName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void createFolder();
              }}
            />
            <Button size="sm" variant="primary" disabled={!folderName.trim()} loading={saving} onClick={createFolder}>
              <FolderPlus />
              Create folder
            </Button>
          </Box>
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
      </Dialog.Body>
      <Dialog.Footer css={styles.footer}>
        <Button size="sm" variant="outline" onClick={onClose} disabled={isLoading || isOpening || saving}>
          Cancel
        </Button>
        {!creating && alternateSelect && (
          <Tooltip content={alternateSelect.tooltip} disabled={!alternateSelect.tooltip}>
            <Button
              size="sm"
              variant="outline"
              onClick={alternateSelect.onSelect}
              disabled={selectionDisabled || !currentPath || isUnavailable || isLoading || saving || isOpening}
            >
              {alternateSelect.label}
            </Button>
          </Tooltip>
        )}
        {!creating && (
          <Button
            size="sm"
            variant="primary"
            onClick={onSelect}
            loading={isOpening}
            disabled={selectionDisabled || !currentPath || isUnavailable || isLoading || saving}
          >
            {selectLabel}
          </Button>
        )}
      </Dialog.Footer>
    </>
  );
};
export const FolderPickerDialog = (props: FolderPickerProps & { open: boolean }) => {
  const styles = useSlotRecipe({ key: "folderPicker" })({});
  return (
    <Dialog.Root
      placement="center"
      scrollBehavior="inside"
      open={props.open}
      onOpenChange={(event) => {
        if (!event.open) props.onClose();
      }}
      closeOnInteractOutside={false}
      lazyMount
      unmountOnExit
    >
      <Dialog.Backdrop />
      <Dialog.Positioner>
        <Dialog.Content css={styles.content}>
          <FolderPicker {...props} />
        </Dialog.Content>
      </Dialog.Positioner>
    </Dialog.Root>
  );
};
