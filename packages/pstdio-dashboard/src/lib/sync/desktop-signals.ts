import { type DesktopSignal, desktopSignalSchema } from "pstdio-api-contracts/desktop-notifications";
import { getCollection, type RuntimeCollections } from "./collections";

type Listener = (signal?: DesktopSignal) => void;
export const resetDesktopSignals = (collections: RuntimeCollections) => listeners.get(collections)?.();
const listeners = new WeakMap<RuntimeCollections, Listener>();
export const subscribeDesktopSignals = (collections: RuntimeCollections, listener: Listener) => {
  listeners.set(collections, listener);
  return () => {
    if (listeners.get(collections) === listener) listeners.delete(collections);
  };
};
export const publishDesktopSignal = (collections: RuntimeCollections, value: unknown) => {
  const listener = listeners.get(collections);
  if (!listener || !collections.isInitialCollectionsSyncComplete()) return;
  const parsed = desktopSignalSchema.safeParse(value);
  if (parsed.success) listener(parsed.data);
};

export const desktopSources = (projectId?: string) => {
  const sources = new Map<string, string>();
  for (const instance of getCollection("extension_instances").state.values()) {
    if (!instance.enabled || instance.scope_type !== "project" || (projectId && instance.scope_id !== projectId))
      continue;
    if (typeof instance.installed_extension_id !== "string") continue;
    const source = getCollection("installed_extension_sources").get(instance.installed_extension_id);
    if (!source || typeof source.extension_id !== "string") continue;
    const manifest = source.manifest_json as { pstdio?: { desktopNotifications?: unknown } } | null;
    if (manifest?.pstdio?.desktopNotifications === true) sources.set(source.id, source.extension_id);
  }
  return sources;
};
