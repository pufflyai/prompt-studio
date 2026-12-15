import { useRef, useState } from "react";
import type { DirectSource } from "@/shared/extensions/direct-install";
import { chooseDeviceFolder } from "@/shared/extensions/read-dropped-folder";
import { useExtensionFolderChooser } from "./extension-folder-chooser";
import { InstallExtensionDialog } from "./install-extension-dialog";
import { InstallMenu } from "./install-source";
import type { useExtensionPanelActions } from "./use-extension-panel-actions";

export const useInstaller = (
  projectId: string | undefined,
  visible: boolean | undefined,
  actions: ReturnType<typeof useExtensionPanelActions>,
) => {
  const { filters, setFilters } = actions;
  const trigger = useRef<HTMLButtonElement>(null);
  const [source, setSource] = useState<DirectSource | "repo">();
  const folderChooser = useExtensionFolderChooser((path, link) => setSource({ kind: "host-folder", path, link }));
  const select = (value: string) => {
    if (value === "device") return chooseDeviceFolder(setSource);
    if (value === "folder") return void folderChooser.choose();
    if (value === "repo") return setSource("repo");
    setFilters({ search: "", browse: value === "psx" });
  };

  return {
    drop: (directory: FileSystemDirectoryEntry) => setSource({ kind: "drop", directory }),
    header: projectId && <InstallMenu trigger={trigger} select={select} browsing={!!filters.browse} />,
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
              setFilters({ search: "" });
            }}
          />
        )}
      </>
    ),
  };
};
