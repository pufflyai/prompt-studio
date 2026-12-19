import { type ExtensionApiMode, legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { readAcceptedRevision } from "pstdio-extensions";
import { createExtensionSourceWatcher, hashExtensionSource } from "pstdio-extensions/authoring";
import type { PreparationEvent } from "pstdio-extensions/preparation-client";
import { publishPreparationEvent } from "pstdio-extensions/preparation-server";
import { createLocalExtensionRootWatcher } from "./extension-root-watcher";

interface WatchState {
  extensionApiMode?: ExtensionApiMode;
  sources: { install_name: string; source_path: string; source_hash?: string | null }[];
  roots: { path: string; ownerRoot: string }[];
  watcher: { refresh(path?: string): Promise<void>; dispose(): void };
}
const watchers = new Map<string, WatchState>();
export type WatchUpdate = { id: string; extensionApiMode?: ExtensionApiMode } & (
  | { kind: "sources"; rows: WatchState["sources"]; sourcePaths: string[]; reconcileAll: boolean }
  | { kind: "roots"; rows: WatchState["roots"] }
);
export const updatePreparationWatcher = async (
  input: WatchUpdate,
  publish: (event: PreparationEvent) => void = publishPreparationEvent,
) => {
  const existing = watchers.get(input.id);
  const previousSources = new Set(existing?.sources.map((row) => row.source_path));
  const addedSources =
    input.kind === "sources" ? input.rows.filter((row) => !previousSources.has(row.source_path)) : [];
  const report = (event: object) => publish({ watchId: input.id, ...event });
  const sourceHash = (sourcePath: string) => {
    try {
      return hashExtensionSource(sourcePath);
    } catch (error) {
      report({ error: error instanceof Error ? error.message : String(error) });
    }
  };
  const reconcileAttachments = async () => {
    // An edit can precede detached registration or land while its worker is absent.
    // Reconcile after watching so a later edit is covered by ordinary notifications.
    for (const row of addedSources) {
      let changed = false;
      let observedHash: string | undefined;
      try {
        const baseline =
          (
            await readAcceptedRevision(
              row.source_path,
              input.extensionApiMode ?? existing?.extensionApiMode ?? legacyExtensionApi,
            )
          )?.sourceHash ?? row.source_hash;
        observedHash = sourceHash(row.source_path);
        changed = Boolean(baseline && observedHash && observedHash !== baseline);
      } catch (error) {
        report({ error: error instanceof Error ? error.message : String(error) });
      }
      report({ sourcePath: row.source_path, sourceHash: observedHash, attachment: true, changed });
    }
  };
  if (existing) {
    const previous = { sources: existing.sources, roots: existing.roots, extensionApiMode: existing.extensionApiMode };
    existing.extensionApiMode = input.extensionApiMode ?? existing.extensionApiMode;
    if (input.kind === "sources") existing.sources = input.rows;
    else existing.roots = input.rows;
    try {
      if (input.kind === "sources") {
        for (const sourcePath of input.sourcePaths) await existing.watcher.refresh(sourcePath);
        if (input.reconcileAll || addedSources.length) await existing.watcher.refresh();
      } else await existing.watcher.refresh();
    } catch (error) {
      Object.assign(existing, previous);
      throw error;
    }
    await reconcileAttachments();
    return;
  }
  const state: WatchState = {
    extensionApiMode: input.extensionApiMode,
    sources: input.kind === "sources" ? input.rows : [],
    roots: input.kind === "roots" ? input.rows : [],
    watcher: null!,
  };
  if (input.kind === "sources")
    state.watcher = await createExtensionSourceWatcher({
      listInstalledSources: async () => state.sources,
      onSourceChanged: async (path, change) =>
        report({ sourcePath: path, sourceHash: sourceHash(path), metadataOnly: change?.kind === "metadata" }),
      onError: (error) => report({ error: error instanceof Error ? error.message : String(error) }),
    });
  else
    state.watcher = await createLocalExtensionRootWatcher({
      listExtensionRoots: async () =>
        state.roots.map((row) => ({ ...row, sync: async () => report({ sourcePath: row.path }) })),
      // Reconcile every native attachment, including recovery after a watcher error.
      onAttach: (row) => report({ sourcePath: row.path, attachment: true }),
      onError: (error) => report({ error: error instanceof Error ? error.message : String(error) }),
    });
  watchers.set(input.id, state);
  await reconcileAttachments();
};
export const disposePreparationWatcher = (id: string) => {
  watchers.get(id)?.watcher.dispose();
  watchers.delete(id);
};
export const disposePreparationWatchers = () => {
  for (const id of watchers.keys()) disposePreparationWatcher(id);
};
