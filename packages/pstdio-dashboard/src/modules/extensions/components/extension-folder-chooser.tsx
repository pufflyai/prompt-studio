import { Button, CloseButton, Dialog, Text } from "@chakra-ui/react";
import { Tooltip } from "@pstdio/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { getDesktopFileBridge } from "@/lib/desktop-files-bridge";
import { listDirectory } from "@/shared/filesystem/file-system-api";
import { FolderPicker } from "@/shared/filesystem/folder-picker";

// OneDrive syncs to ~/Library/CloudStorage on macOS and to a folder in the home folder on Windows.
const oneDriveParents = ["~/Library/CloudStorage", "~"];

const startFolder = async () => {
  for (const parent of oneDriveParents) {
    const listing = await listDirectory(parent).catch(() => undefined);
    const folder = listing?.entries.find((entry) => entry.isDirectory && /^OneDrive\b/i.test(entry.name));
    if (folder) return folder.path;
  }
  return "~";
};

const folderName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

type Choosing = { kind: "picker"; initialPath: string } | { kind: "choice"; path: string };

/**
 * Chooses an extension folder to install, or to link so its later edits arrive as updates. The desktop app uses the
 * system folder dialog, which cannot hold the link option, so the choice follows it.
 */
export const useExtensionFolderChooser = (onChoose: (path: string, link: boolean) => void) => {
  const { t } = useTranslation("projects");
  const [choosing, setChoosing] = useState<Choosing>();
  const close = () => setChoosing(undefined);
  const finish = (path: string, link: boolean) => {
    close();
    onChoose(path, link);
  };
  const title = t("projectSettings.extensionsPanel.dropZone.chooseTitle");

  const choose = async () => {
    const desktop = getDesktopFileBridge();
    if (desktop?.chooseFolder) {
      const path = await desktop.chooseFolder({
        title,
        buttonLabel: t("projectSettings.extensionsPanel.dropZone.choose"),
      });
      if (path) setChoosing({ kind: "choice", path });
      return;
    }
    setChoosing({ kind: "picker", initialPath: await startFolder() });
  };

  const dialogs = (
    <>
      <Dialog.Root
        open={choosing?.kind === "picker"}
        onOpenChange={(event) => !event.open && close()}
        closeOnInteractOutside={false}
        lazyMount
        unmountOnExit
      >
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <FolderPicker
              initialPath={choosing?.kind === "picker" ? choosing.initialPath : undefined}
              title={title}
              selectLabel={t("projectSettings.extensionsPanel.dropZone.install")}
              alternateSelect={{
                label: t("projectSettings.extensionsPanel.linkFolder.select"),
                tooltip: t("projectSettings.extensionsPanel.linkFolder.tooltip"),
                onSelect: (path) => finish(path, true),
              }}
              onClose={close}
              onSelect={async (path) => finish(path, false)}
            />
          </Dialog.Content>
        </Dialog.Positioner>
      </Dialog.Root>
      <Dialog.Root size="sm" open={choosing?.kind === "choice"} onOpenChange={(event) => !event.open && close()}>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title asChild>
                <Text textStyle="heading/M">
                  {t("projectSettings.extensionsPanel.dropZone.choiceTitle", {
                    name: choosing?.kind === "choice" ? folderName(choosing.path) : "",
                  })}
                </Text>
              </Dialog.Title>
              <Dialog.CloseTrigger asChild>
                <CloseButton size="sm" />
              </Dialog.CloseTrigger>
            </Dialog.Header>
            <Dialog.Footer>
              <Tooltip content={t("projectSettings.extensionsPanel.linkFolder.tooltip")}>
                <Button variant="outline" onClick={() => choosing?.kind === "choice" && finish(choosing.path, true)}>
                  {t("projectSettings.extensionsPanel.linkFolder.select")}
                </Button>
              </Tooltip>
              <Button variant="primary" onClick={() => choosing?.kind === "choice" && finish(choosing.path, false)}>
                {t("projectSettings.extensionsPanel.dropZone.install")}
              </Button>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Dialog.Root>
    </>
  );

  return { choose, dialogs };
};
