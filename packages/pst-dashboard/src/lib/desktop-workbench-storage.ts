import { dashboardWorkbenchStorageNamespace } from "@/shared/app/dashboard-workbench-storage-keys";
import type { WorkbenchStorageLike } from "@/workbench/public/storage";

interface DesktopWorkbenchState {
  values: Record<string, string>;
}

interface DesktopWorkbenchStorage extends WorkbenchStorageLike {
  entries: () => Iterable<[string, string]>;
}

export interface DesktopWorkbenchStorageBridge {
  notifications?: import("pst-api-contracts").DesktopNotificationBridge;
  getWorkbenchState: () => Promise<DesktopWorkbenchState>;
  setWorkbenchItem: (key: string, value: string | null, changedProperty?: string) => Promise<void>;
  onWorkbenchItemChanged?: (listener: (key: string, value: string | null) => void) => () => void;
}

declare global {
  interface Window {
    promptStudioDesktop?: DesktopWorkbenchStorageBridge;
  }
}

// Desktop discards browser storage on quit. Everything the dashboard saves, including
// unsent chat drafts, survives a restart through Electron.
export const createDesktopWorkbenchStorage = async (
  bridge: DesktopWorkbenchStorageBridge | undefined,
  signal?: AbortSignal,
) => {
  signal?.throwIfAborted();
  if (!bridge) return undefined;
  const pending = new Map<string, string | null>();
  let values: Map<string, string> | undefined;
  const receive = (key: string, value: string | null) => {
    if (signal?.aborted) return;
    if (!values) {
      pending.set(key, value);
      return;
    }
    const oldValue = values.get(key) ?? null;
    if (oldValue === value) return;
    if (value === null) values.delete(key);
    else values.set(key, value);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new StorageEvent("storage", { key, oldValue, newValue: value }));
    }
  };
  const stop = bridge.onWorkbenchItemChanged?.(receive);
  if (stop) signal?.addEventListener("abort", stop, { once: true });
  let state: DesktopWorkbenchState;
  try {
    state = await bridge.getWorkbenchState();
    signal?.throwIfAborted();
  } catch (error) {
    if (stop && !signal?.aborted) {
      signal?.removeEventListener("abort", stop);
      stop();
    }
    throw error;
  }
  const items = new Map(Object.entries(state.values));
  values = items;
  for (const [key, value] of pending) receive(key, value);
  pending.clear();

  return {
    entries: () => items.entries(),
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value, changedProperty?: string) => {
      items.set(key, value);
      void bridge.setWorkbenchItem(key, value, changedProperty);
    },
    removeItem: (key) => {
      items.delete(key);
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
    setItem: (key, value, changedProperty?: string) => storageFor(key).setItem(key, value, changedProperty),
    removeItem: (key) => storageFor(key).removeItem?.(key),
  } satisfies DesktopWorkbenchStorage;
};
