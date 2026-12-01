import type { CloudProjectCatalogEntry, DeviceLogin, ProjectCopyAccount } from "@pstdio/sdk/client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { getRuntimeApiClient } from "@/lib/api";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { isProjectWorkspaceAttached } from "@/shared/workspaces/workspace-state";
import { cloudProjectCatalogKey } from "../data/project-catalog";

// `~/Projects/<name>`, without characters that would make a nested or invalid folder name.
export const defaultProjectFolder = (name: string) =>
  `~/Projects/${name.replace(/[/\\:*?"<>|]+/g, "-").trim() || "project"}`;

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
        folder,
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
  return {
    folder,
    setFolder,
    needsFolder,
    preparingFolder,
    showFolder: !blocked && !preparingFolder && (entry?.presence === "cloud-only" || needsFolder),
    folderReady,
    /** A new download needs a folder name first. */
    folderMissing: entry?.presence === "cloud-only" && !folderReady,
    openInFolder: () => openInFolder.mutate(),
    openingInFolder: openInFolder.isPending,
    canOpenInFolder:
      needsFolder && folderReady && Boolean(entry?.online) && !openInFolder.isPending && !preparingFolder,
    openError: openInFolder.error,
  };
};
