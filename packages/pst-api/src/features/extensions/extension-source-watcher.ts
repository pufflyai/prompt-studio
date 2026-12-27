import { type ExtensionApiMode, legacyExtensionApi } from "pst-api-contracts/extension-host";
import { readAcceptedRevision, subscribePreparationEvents, withBackgroundPreparation } from "pst-extensions";
import {
  createExtensionSourceWatcher as createLocalWatcher,
  type CreateExtensionSourceWatcherInput as LocalWatcherInput,
} from "pst-extensions/authoring";
import { withPreparationContinuation } from "pst-extensions/preparation-client";
import { runExtensionPreparation } from "./extension-preparation";
import type { ExtensionWatchProcess } from "./extension-watch-process";
import { createPreparationWatchRefresh } from "./preparation-watch-refresh";
import type { WatchUpdate } from "./preparation-watchers";

export type { ExtensionSourceWatcher } from "pst-extensions/authoring";

type InstalledSourceRegistration = Awaited<ReturnType<LocalWatcherInput["listInstalledSources"]>>[number] & {
  source_hash?: string | null;
};

export type CreateExtensionSourceWatcherInput = Omit<LocalWatcherInput, "listInstalledSources"> & {
  listInstalledSources: () => Promise<InstalledSourceRegistration[]>;
  extensionApiMode?: ExtensionApiMode;
  onSourceAttached?: (sourcePath: string) => Promise<unknown>;
  afterSourceChanged?: (sourcePath: string, origin?: "attachment" | "edit") => Promise<unknown>;
};

export const createExtensionSourceWatcher = async (
  input: CreateExtensionSourceWatcherInput,
  watchProcess?: ExtensionWatchProcess,
) => {
  if (input.watch || input.includeIgnoredPath) {
    const watcher = await createLocalWatcher({
      ...input,
      onSourceChanged: async (path, change) => {
        await input.onSourceChanged(path, change);
        await input.afterSourceChanged?.(path);
      },
    });
    return { ...watcher, adopt: (path: string) => watcher.refresh(path) };
  }
  const id = crypto.randomUUID();
  let disposed = false;
  let registered = false;
  type Change = { started: boolean; origin: "attachment" | "edit"; work: Promise<void> };
  const running = new Map<string, Change>();
  const attachments = new Set<string>();
  // Runtime acceptance intentionally retains A after an observed frontend edit B.
  // Worker replacement must not keep promoting that same B as a new live edit.
  const observedHashes = new Map<string, string | undefined>();
  // Project attachment can repeat without changing the accepted runtime.
  // Keep that baseline separate from the most recent watched frontend edit.
  const acceptedHashes = new Map<string, string | undefined>();
  const adoptions = new Map<string, symbol>();
  let attaching: Promise<void> | undefined;
  const updateFrontend = async (path: string, origin: Change["origin"]) => {
    const refresh = origin === "attachment" ? (input.onSourceAttached ?? input.onSourceChanged) : input.onSourceChanged;
    const update = () => withBackgroundPreparation(async () => refresh(path));
    try {
      const accepted =
        origin === "edit" || (await readAcceptedRevision(path, input.extensionApiMode ?? legacyExtensionApi));
      if (accepted)
        await withPreparationContinuation(update, { priority: origin === "edit" ? "requested" : "background" });
      else await update();
      return true;
    } catch (error) {
      input.onError?.(error);
      return false;
    }
  };
  const changed = (path: string, origin: Change["origin"] = "attachment") => {
    if (disposed) return;
    const previous = running.get(path);
    if (previous && !previous.started) {
      if (origin === "edit") previous.origin = origin;
      return previous.work;
    }
    let created: Change;
    const run = async () => {
      let updated = false;
      try {
        if (disposed || !observedHashes.has(path)) return;
        created.started = true;
        updated = await updateFrontend(path, created.origin);
      } finally {
        // Frontend freshness belongs to the manager. Provisioning and disposal
        // still own every earlier generation, even if this frontend fails.
        await previous?.work.catch(() => {});
      }
      if (updated) {
        try {
          await withBackgroundPreparation(async () => input.afterSourceChanged?.(path, created.origin));
        } catch (error) {
          input.onError?.(error);
        }
      }
    };
    const work = Promise.resolve()
      .then(run)
      .finally(() => {
        if (running.get(path) === created) running.delete(path);
      });
    created = { started: false, origin, work };
    running.set(path, created);
    return work;
  };
  const reconcileAttachment = () => {
    if (disposed || attaching) return;
    const path = attachments.values().next().value;
    if (!path) return;
    attachments.delete(path);
    // Admit one offline check at a time. Ordinary edits can enqueue fresh work
    // without waiting behind every source attached after startup/worker loss.
    attaching = Promise.resolve()
      .then(() => changed(path))
      .finally(() => {
        attaching = undefined;
        reconcileAttachment();
      });
  };
  const observe = (path: string, hash: unknown) => {
    if (typeof hash !== "string") return false;
    const previous = observedHashes.get(path);
    observedHashes.set(path, hash);
    return hash === previous;
  };
  const restore = () => (watchProcess ? refresh() : withPreparationContinuation(refresh, { priority: "restoration" }));
  const unsubscribe = (watchProcess?.subscribe ?? subscribePreparationEvents)((event) => {
    if (disposed) return;
    if (registered && (event.kind === "worker-ready" || event.kind === "worker-lost")) {
      void restore().catch((error) => input.onError?.(error));
      return;
    }
    if (event.watchId !== id) return;
    if (typeof event.error === "string") {
      input.onError?.(new Error(event.error));
      return;
    }
    if (typeof event.sourcePath !== "string" || !observedHashes.has(event.sourcePath)) return;
    const repeated = observe(event.sourcePath, event.sourceHash);
    // Touches and dependency notifications can repeat the same own-source bytes.
    // Recheck frontend inputs without retiring an installation as if this were a new edit.
    const reconciliation = repeated || (event.attachment === true && event.changed !== true);
    if (reconciliation) {
      attachments.add(event.sourcePath);
      reconcileAttachment();
    } else {
      attachments.delete(event.sourcePath);
      changed(event.sourcePath, "edit");
    }
  });
  const refreshOwner = createPreparationWatchRefresh(async (refresh, signal) => {
    if (disposed) return;
    const rows = (await input.listInstalledSources()).map(({ install_name, source_path, source_hash }) => ({
      install_name,
      source_path,
      source_hash,
    }));
    if (disposed) return;
    const paths = new Set(rows.map((row) => row.source_path));
    for (const path of observedHashes.keys())
      if (!paths.has(path)) {
        observedHashes.delete(path);
        acceptedHashes.delete(path);
        adoptions.delete(path);
        attachments.delete(path);
      }
    for (const row of rows) {
      if (observedHashes.has(row.source_path)) continue;
      observedHashes.set(row.source_path, undefined);
      acceptedHashes.set(row.source_path, row.source_hash ?? undefined);
    }
    const update: WatchUpdate = {
      id,
      kind: "sources",
      rows,
      extensionApiMode: input.extensionApiMode ?? legacyExtensionApi,
      ...refresh,
    };
    if (watchProcess) await watchProcess.run({ task: "watch.update", input: update }, signal);
    else await runExtensionPreparation("watch.update", update, { priority: "background", signal });
  });
  const refresh = refreshOwner.refresh;
  try {
    await refresh();
    registered = true;
  } catch (error) {
    disposed = true;
    attachments.clear();
    observedHashes.clear();
    acceptedHashes.clear();
    adoptions.clear();
    unsubscribe();
    await refreshOwner.dispose();
    await Promise.allSettled([...running.values()].map((change) => change.work));
    throw error;
  }
  return {
    refresh,
    // The runtime adopted the accepted bytes and builds their views. A watch event that reports
    // the same hash, such as an upgrade written into a watched folder, only reconciles like a repeat.
    adopt: async (path: string) => {
      // Two upgrades can finish reading the accepted revision out of order.
      const adoption = Symbol();
      if (observedHashes.has(path)) adoptions.set(path, adoption);
      const hash = (await readAcceptedRevision(path, input.extensionApiMode ?? legacyExtensionApi))?.sourceHash;
      if (hash && adoptions.get(path) === adoption) {
        if (acceptedHashes.get(path) !== hash || observedHashes.get(path) === undefined) observedHashes.set(path, hash);
        acceptedHashes.set(path, hash);
      }
      await refresh(path);
    },
    dispose: async () => {
      disposed = true;
      attachments.clear();
      observedHashes.clear();
      acceptedHashes.clear();
      adoptions.clear();
      unsubscribe();
      await refreshOwner.dispose();
      await Promise.allSettled(
        [...running.values()].map((change) => change.work).concat(attaching ?? Promise.resolve()),
      );
      if (watchProcess) await watchProcess.run({ task: "watch.dispose", input: { id } }).catch(() => {});
      else await runExtensionPreparation("watch.dispose", { id }).catch(() => {});
    },
  };
};
