import type { ProjectSyncStatus } from "pstdio-api-contracts";
import type { ScopedDeviceLogin } from "./native-store";
import type { createProjectCopyStore, ProjectCopy } from "./project-copy-store";

type CopyDevice = Pick<ScopedDeviceLogin, "managerOrigin" | "accountId" | "userId" | "deviceId">;

export const deviceProjectCopyKey = (device: CopyDevice, projectId: string) =>
  JSON.stringify([device.managerOrigin, device.accountId, device.userId, device.deviceId, projectId]);

export const syncNeedsRetry = (status: ProjectSyncStatus | undefined) =>
  status?.state === "needs-attention" || Boolean(status?.sources?.some((source) => source.error));

export const requestManualCopy = async (
  copies: ReturnType<typeof createProjectCopyStore>,
  folderErrors: Map<string, string>,
  choice?: ProjectCopy,
  folder?: string,
) => {
  if (!choice) return;
  folderErrors.delete(deviceProjectCopyKey(choice, choice.projectId));
  // A retry without a folder keeps the folder chosen for the first attempt.
  const chosen = folder ?? choice.folder;
  // An automatic copy becomes a manual one only with a folder; otherwise opening it asks where its files go.
  const automatic = choice.automatic && !chosen ? choice.automatic : undefined;
  if (choice.phase === "cloud-only" || automatic !== choice.automatic || chosen !== choice.folder)
    await copies.write({ ...choice, phase: "downloading", automatic, folder: chosen });
};

/** The download dialog shows this; with a chosen folder it says what went wrong there. */
export const folderErrorMessage = (choice: ProjectCopy, error: unknown) => {
  const reason = choice.folder && error instanceof Error ? ` ${error.message}` : "";
  return `Prompt Studio could not prepare the project folder.${reason} Retry to finish opening it.`;
};

/** An already downloaded project without a folder here gets the folder a person chose for it. */
export const recordChosenFolder = (
  copies: ReturnType<typeof createProjectCopyStore>,
  login: CopyDevice,
  projectId: string,
  name: string,
  folder: string,
) => {
  const { managerOrigin, accountId, userId, deviceId } = login;
  return copies.write({
    managerOrigin,
    accountId,
    ...(userId && { userId }),
    deviceId,
    projectId,
    name,
    phase: "downloading",
    folder,
  });
};

/** A folder chosen while a retry runs is kept for when the download finishes. */
export const keepChosenFolder = async <T>(
  copies: ReturnType<typeof createProjectCopyStore>,
  folderErrors: Map<string, string>,
  choice: ProjectCopy | undefined,
  folder: string | undefined,
  result: T,
) => {
  if (folder) await requestManualCopy(copies, folderErrors, choice, folder);
  return result;
};

export const createCopyRetries = (input: {
  refresh(): Promise<void>;
  local(id: string): Promise<unknown>;
  retry(id: string, requireCurrent: () => Promise<void>): Promise<void>;
  requireCurrent(login: ScopedDeviceLogin, id: string): Promise<void>;
  changed?(): void;
}) => {
  const pending = new Set<string>();
  return {
    active: (login: ScopedDeviceLogin, id: string) => pending.has(deviceProjectCopyKey(login, id)),
    start(login: ScopedDeviceLogin, id: string) {
      const key = deviceProjectCopyKey(login, id);
      const requireCurrent = () => input.requireCurrent(login, id);
      pending.add(key);
      void input
        .refresh()
        .then(async () => {
          if (!(await input.local(id))) return;
          await requireCurrent();
          await input.retry(id, requireCurrent);
        })
        .catch(() => {})
        .finally(() => {
          pending.delete(key);
          input.changed?.();
        });
    },
  };
};

export const fenceCopySyncStatus = async (
  id: string,
  login: ScopedDeviceLogin | null,
  read: () => Promise<ProjectSyncStatus>,
  copies: ReturnType<typeof createProjectCopyStore>,
  retries: ReturnType<typeof createCopyRetries>,
) => {
  const pending = login && retries.active(login, id);
  const status = await read();
  if (!login) return status;
  if (status.state === "needs-attention" && (pending || retries.active(login, id)))
    return { ...status, state: "first-download-incomplete" as const, offlineReady: false };
  if (status.state !== "local") return status;
  const choice = (await copies.forAccount(login)).find((row) => row.projectId === id);
  return choice?.phase === "downloading"
    ? { state: "first-download-incomplete" as const, offlineReady: false }
    : status;
};
