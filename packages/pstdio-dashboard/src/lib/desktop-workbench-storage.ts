import type { WorkbenchStorageLike } from "@pstdio/workbench/storage";
import { dashboardWorkbenchStorageNamespace } from "@/shared/app/dashboard-workbench-storage-keys";

interface DesktopWorkbenchState {
  values: Record<string, string>;
}

export interface DesktopWorkbenchStorageBridge {
  getWorkbenchState: () => Promise<DesktopWorkbenchState>;
  setWorkbenchItem: (key: string, value: string | null) => Promise<void>;
}

declare global {
  interface Window {
    promptStudioDesktop?: DesktopWorkbenchStorageBridge;
  }
}

// Desktop discards browser storage on quit. Everything the dashboard saves, including
// unsent chat drafts, survives a restart through Electron.
export const createDesktopWorkbenchStorage = async (bridge: DesktopWorkbenchStorageBridge | undefined) => {
  if (!bridge) return undefined;
  const values = new Map(Object.entries((await bridge.getWorkbenchState()).values));

  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
      void bridge.setWorkbenchItem(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
      void bridge.setWorkbenchItem(key, null);
    },
  } satisfies WorkbenchStorageLike;
};

export const scopeDesktopWorkbenchStorage = (
  shared: WorkbenchStorageLike,
  windowState: Pick<Storage, "getItem" | "setItem" | "removeItem">,
) => {
  const prefix = `${dashboardWorkbenchStorageNamespace}:`;
  // Additional windows keep their own project selection and layout through reloads.
  const storageFor = (key: string) =>
    key.startsWith(prefix) && !key.startsWith(`${prefix}preferences:`) ? windowState : shared;
  return {
    getItem: (key) => storageFor(key).getItem(key),
    setItem: (key, value) => storageFor(key).setItem(key, value),
    removeItem: (key) => storageFor(key).removeItem?.(key),
  } satisfies WorkbenchStorageLike;
};
