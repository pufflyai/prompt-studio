import { Box, Button, HStack, Icon, Menu, Popover, Portal, Spinner, Stack, Text } from "@chakra-ui/react";
import { AlertMessage } from "@pstdio/ui";
import { ChevronDown, FolderOpen, FolderPlus, Github, Plus } from "lucide-react";
import { type DragEvent, type RefObject, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ExtensionActionState } from "./extension-action-feedback";

export interface ExtensionFolderDropZoneProps {
  /** Status text for the folder copy while it is running. */
  addingLabel?: string;
  onDropFolder: (directory: FileSystemDirectoryEntry) => void;
  installMenu?: {
    trigger?: RefObject<HTMLButtonElement | null>;
    onFolder: () => void;
    onGitHub: () => void;
  };
  /** The last folder install or link that failed. */
  error?: ExtensionActionState;
  onDismissError?: () => void;
  onRetryError?: () => void;
}

const carriesFiles = (event: DragEvent) => event.dataTransfer.types.includes("Files");

export const ExtensionFolderDropZone = (props: ExtensionFolderDropZoneProps) => {
  const { addingLabel, onDropFolder, installMenu, error, onDismissError, onRetryError } = props;
  const { t } = useTranslation("projects");
  const [dragging, setDragging] = useState(false);
  const [dropError, setDropError] = useState<string>();
  const adding = addingLabel !== undefined;
  const failed = error?.status === "error" ? error : undefined;
  const shown = dropError ? { label: dropError, error: undefined, retryable: false } : failed;

  const handleDragOver = (event: DragEvent) => {
    if (adding || !carriesFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setDragging(true);
  };

  const handleDragLeave = (event: DragEvent) => {
    // Moving onto a child element fires dragleave on the zone too; only leaving the zone counts.
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setDragging(false);
  };

  const handleDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (adding) return;
    setDropError(undefined);

    // Capture the directory during the drop event so Retry can read it again after edits.
    const entry = event.dataTransfer.items[0]?.webkitGetAsEntry();
    if (!entry?.isDirectory) {
      setDropError(t("projectSettings.extensionsPanel.dropZone.notFolder"));
      return;
    }

    onDropFolder(entry as FileSystemDirectoryEntry);
  };

  const dismiss = () => {
    if (dropError) setDropError(undefined);
    else onDismissError?.();
  };

  return (
    <Stack
      position="relative"
      layerStyle={dragging ? "dropZone.active" : "dropZone.idle"}
      alignItems="center"
      gap="2xs"
      paddingX="lg"
      paddingY="md"
      color="fg.muted"
      onDragEnter={handleDragOver}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      data-testid="extension-folder-drop-zone"
    >
      <HStack gap="xs">
        {adding ? (
          <Spinner size="xs" />
        ) : (
          <Icon boxSize="4">
            <FolderPlus />
          </Icon>
        )}
        <Text textStyle="label/S/medium">{addingLabel ?? t("projectSettings.extensionsPanel.dropZone.title")}</Text>
      </HStack>
      <Popover.Root
        open={shown !== undefined}
        onOpenChange={(details) => !details.open && dismiss()}
        closeOnInteractOutside={false}
        autoFocus={false}
        positioning={{ placement: "bottom" }}
      >
        <Popover.Anchor asChild>
          <Box marginTop="xs">
            {installMenu && (
              <Menu.Root>
                <Menu.Trigger asChild>
                  <Button size="xs" variant="outline" disabled={adding} ref={installMenu.trigger}>
                    <Plus />
                    {t("projectSettings.extensionsPanel.install.title", "Install extension")}
                    <ChevronDown />
                  </Button>
                </Menu.Trigger>
                <Portal>
                  <Menu.Positioner>
                    <Menu.Content>
                      <Menu.Item value="folder" onSelect={installMenu.onFolder}>
                        <FolderOpen />
                        {t("projectSettings.extensionsPanel.install.folder", "Install from folder")}…
                      </Menu.Item>
                      <Menu.Item value="repo" onSelect={installMenu.onGitHub}>
                        <Github />
                        {t("projectSettings.extensionsPanel.install.github", "Install from GitHub")}…
                      </Menu.Item>
                    </Menu.Content>
                  </Menu.Positioner>
                </Portal>
              </Menu.Root>
            )}
          </Box>
        </Popover.Anchor>
        <Portal>
          <Popover.Positioner>
            <Popover.Content
              width="sm"
              padding="0"
              bg="transparent"
              borderWidth="0"
              boxShadow="none"
              data-testid="extension-folder-error"
            >
              <AlertMessage
                compact
                status="error"
                title={shown?.label}
                onClose={dismiss}
                endElement={
                  shown?.retryable !== false &&
                  onRetryError && (
                    <Button onClick={onRetryError}>
                      {t("projectSettings.extensionsPanel.feedback.retry", "Retry")}
                    </Button>
                  )
                }
              >
                {shown?.error}
              </AlertMessage>
            </Popover.Content>
          </Popover.Positioner>
        </Portal>
      </Popover.Root>
    </Stack>
  );
};
