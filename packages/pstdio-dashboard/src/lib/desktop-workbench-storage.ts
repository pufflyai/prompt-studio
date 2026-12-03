import type { WorkbenchStorageLike } from "@pstdio/workbench/storage";
import { dashboardWorkbenchStorageNamespace } from "@/shared/app/dashboard-workbench-storage-keys";

interface DesktopWorkbenchState {
  values: Record<string, string>;
}

interface DesktopWorkbenchStorage extends WorkbenchStorageLike {
  entries: () => Iterable<[string, string]>;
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
    entries: () => values.entries(),
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
      void bridge.setWorkbenchItem(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
      void bridge.setWorkbenchItem(key, null);
    },
  } satisfies DesktopWorkbenchStorage;
};

const viewStatePrefix = `${dashboardWorkbenchStorageNamespace}:`;
const isWindowStateKey = (key: string) =>
  key.startsWith(viewStatePrefix) && !key.startsWith(`${viewStatePrefix}preferences:`);
export const captureProjectWindowState = (storage: DesktopWorkbenchStorage | undefined, projectId: string) => {
  const projectScope = `project/${projectId}`;
  const projectState: [string, string][] = [];
  for (const [key, value] of storage?.entries() ?? []) {
    if (!isWindowStateKey(key)) continue;
    const scope = key.slice(key.indexOf(":", viewStatePrefix.length) + 1);
    if (
      scope === projectId ||
      scope === projectScope ||
      scope.startsWith(`${projectScope}/`) ||
      scope.startsWith(`scope:${JSON.stringify(projectScope)}`)
    )
      projectState.push([key, value]);
  }
  return Object.fromEntries(projectState);
};

export const scopeDesktopWorkbenchStorage = (
  shared: DesktopWorkbenchStorage,
  windowState: WorkbenchStorageLike,
  initialState?: Readonly<Record<string, string>>,
) => {
  // Additional windows keep their own project selection and layout through reloads.
  for (const [key, value] of Object.entries(initialState ?? {})) {
    if (isWindowStateKey(key)) windowState.setItem(key, value);
  }
  const storageFor = (key: string) => (isWindowStateKey(key) ? windowState : shared);
  return {
    *entries() {
      for (let index = 0; index < (windowState.length ?? 0); index++) {
        const key = windowState.key?.(index);
        if (!key || !isWindowStateKey(key)) continue;
        const value = windowState.getItem(key);
        if (value !== null) yield [key, value];
      }
      for (const [key, value] of shared.entries()) {
        if (!isWindowStateKey(key)) yield [key, value];
      }
    },
    getItem: (key) => storageFor(key).getItem(key),
    setItem: (key, value) => storageFor(key).setItem(key, value),
    removeItem: (key) => storageFor(key).removeItem?.(key),
  } satisfies DesktopWorkbenchStorage;
};
