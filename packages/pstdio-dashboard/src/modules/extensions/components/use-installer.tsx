import { useRef, useState } from "react";
import type { DirectSource } from "@/shared/extensions/direct-install";
import { useExtensionFolderChooser } from "./extension-folder-chooser";
import { InstallExtensionDialog } from "./install-extension-dialog";
import type { useExtensionPanelActions } from "./use-extension-panel-actions";

export const useInstaller = (
  projectId: string | undefined,
  visible: boolean | undefined,
  actions: ReturnType<typeof useExtensionPanelActions>,
) => {
  const trigger = useRef<HTMLButtonElement>(null);
  const [source, setSource] = useState<DirectSource | "repo">();
  const folderChooser = useExtensionFolderChooser((path, link) => setSource({ kind: "host-folder", path, link }));
  return {
    drop: (directory: FileSystemDirectoryEntry) => setSource({ kind: "drop", directory }),
    menu: projectId
      ? {
          trigger,
          onFolder: folderChooser.choose,
          onGitHub: () => setSource("repo"),
        }
      : undefined,
    dialogs: (
      <>
        {folderChooser.dialogs}
        {projectId && source && visible !== false && (
          <InstallExtensionDialog
            projectId={projectId}
            initial={source}
            trigger={() => trigger.current}
            close={() => setSource(undefined)}
            install={async (review) => {
              await actions.handleDirectInstall(review);
              actions.setFilters({ search: "" });
            }}
          />
        )}
      </>
    ),
  };
};
