import type { CloudProjectCatalogEntry, DeviceLogin, ProjectCopyAccount } from "@pstdio/sdk/client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { getRuntimeApiClient } from "@/lib/api";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { isProjectWorkspaceAttached } from "@/shared/workspaces/workspace-state";
import { cloudProjectCatalogKey } from "../data/project-catalog";

/** The project name without characters that would make a nested or invalid folder name. */
export const projectFolderName = (name: string) => name.replace(/[/\\:*?"<>|]+/g, "-").trim() || "project";
export const defaultProjectFolder = (name: string) => `~/Projects/${projectFolderName(name)}`;

/** The folder a Cloud project's files go to on this device, and opening a downloaded project in it. */
export const useCloudProjectFolder = (input: {
  id: string;
  name: string;
  entry?: CloudProjectCatalogEntry;
  account?: ProjectCopyAccount;
  login?: DeviceLogin;
  invalidated: boolean;
  blocked: boolean;
  /** The dialog opened because this downloaded project has no folder on this device. */
  asked: boolean;
  refetch: (options: { cancelRefetch: boolean }) => Promise<unknown>;
}) => {
  const { id, name, entry, account, login, invalidated, blocked, asked, refetch } = input;
  const [chosenFolder, setFolder] = useState<string>();
  const folder = chosenFolder ?? defaultProjectFolder(name);
  // A Cloud project that downloaded on its own has records here but no folder yet.
  const needsFolder = asked && entry?.presence === "downloaded" && !isProjectWorkspaceAttached(id);
  const queryClient = useQueryClient();
  const openInFolder = useMutation({
    mutationFn: () =>
      getRuntimeApiClient(getRuntimeCollections()).account.downloadCloudProject(id, {
        expected: account,
        expectedDevice: login,
        folder: folder.trim(),
      }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: cloudProjectCatalogKey }),
  });
  const preparingFolder = openInFolder.isSuccess && (needsFolder || entry?.presence === "downloading");
  useEffect(() => {
    if (!preparingFolder || invalidated) return;
    const timer = setInterval(() => {
      void refetch({ cancelRefetch: false });
    }, 1500);
    return () => clearInterval(timer);
  }, [preparingFolder, invalidated, refetch]);
  const folderReady = folder.trim() !== "";
  // A new download chooses its folder; after a failed preparation, Retry can choose another one.
  const downloadChoosesFolder = entry?.presence === "cloud-only" || Boolean(entry?.downloadError);
  return {
    folder,
    setFolder: (next: string) => {
      openInFolder.reset();
      setFolder(next);
    },
    needsFolder,
    preparingFolder,
    showFolder: !blocked && !preparingFolder && (downloadChoosesFolder || needsFolder),
    /** The folder Download or Retry sends; a retry without one keeps the first attempt's folder. */
    downloadFolder: downloadChoosesFolder ? folder.trim() : undefined,
    folderReady,
    /** A new download needs a folder name first. */
    folderMissing: downloadChoosesFolder && !folderReady,
    openInFolder: () => openInFolder.mutate(),
    openingInFolder: openInFolder.isPending,
    canOpenInFolder:
      needsFolder && folderReady && Boolean(entry?.online) && !openInFolder.isPending && !preparingFolder,
    openError: openInFolder.error,
  };
};
