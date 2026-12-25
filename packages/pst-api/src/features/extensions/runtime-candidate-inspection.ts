import { dirname } from "node:path";
import { type ExtensionApiMode, legacyExtensionApi } from "pst-api-contracts/extension-host";
import { withBackgroundPreparation } from "pst-extensions";
import { runExtensionPreparation } from "./extension-preparation";
import type { checkExtensionSource } from "./extension-runtime";

// Candidate inspection is speculation, independent of the per-source frontend
// generation. A later edit can cancel a suspended evaluation before refreshing.
export const createRuntimeCandidateInspection = (input: {
  extensionApiMode?: ExtensionApiMode;
  acceptedId: (path: string) => Promise<string | null | undefined>;
  isEligible: (path: string) => Promise<boolean>;
  onError: (error: unknown, sourcePath?: string) => void;
}) => {
  const extensionApiMode = input.extensionApiMode ?? legacyExtensionApi;
  const completed = new Map<string, string>();
  const active = new Map<string, { controller: AbortController; work: Promise<void> }>();
  const running = new Set<Promise<void>>();
  // Full dependency inspection is speculative. Keep accepted code available
  // while the dashboard opens, then drain unchanged attachments one at a time.
  const deferred = new Set<string>();
  let resumed = false;
  let disposed = false;
  const cancel = (path: string) => {
    deferred.delete(path);
    active.get(path)?.controller.abort(new Error("Runtime candidate superseded."));
    active.delete(path);
  };
  const inspect = (path: string, unchangedAttachment = false) => {
    if (disposed) return Promise.resolve();
    if (unchangedAttachment && !resumed) {
      deferred.add(path);
      return Promise.resolve();
    }
    cancel(path);
    const controller = new AbortController();
    const work = withBackgroundPreparation(async () => {
      if (!(await input.isEligible(path))) return;
      controller.signal.throwIfAborted();
      // Every notification gets a fresh full identity, including dependency and
      // host inputs. Own-source hashes cannot coalesce dependency-only edits.
      const key = await runExtensionPreparation<string>(
        "runtime.key",
        { sourcePath: path, extensionApiMode },
        { signal: controller.signal },
      );
      if (key === (await input.acceptedId(path)) || completed.get(path) === key) return;
      // Registration and cached acceptance are metadata, not permission to execute
      // edited code. Ownership may have disappeared during the identity lookup.
      if (!(await input.isEligible(path))) return;
      controller.signal.throwIfAborted();
      const checked = await runExtensionPreparation<Awaited<ReturnType<typeof checkExtensionSource>>>(
        "source.check",
        { sourcePath: path, extensionsRoot: dirname(path), options: { extensionApiMode } },
        { signal: controller.signal },
      );
      controller.signal.throwIfAborted();
      // Preparation can observe a newer edit than the preceding key lookup.
      const checkedId = checked.loaded?.preparedRevision?.id;
      if (checkedId) completed.set(path, checkedId);
    })
      .catch((error) => {
        if (!controller.signal.aborted) input.onError(error, path);
      })
      .finally(() => {
        if (active.get(path)?.controller === controller) active.delete(path);
        running.delete(work);
      });
    running.add(work);
    active.set(path, { controller, work });
    return work;
  };
  return {
    cancel,
    reconcile: async () => {
      await Promise.all(
        [...active].map(async ([path, owner]) => {
          if ((await input.isEligible(path)) || active.get(path) !== owner) return;
          cancel(path);
          await owner.work;
        }),
      );
    },
    inspect,
    async resume() {
      resumed = true;
      // A real edit can cancel a queued reconciliation, even mid-drain.
      for (const path of deferred) await inspect(path);
    },
    dispose: async () => {
      disposed = true;
      deferred.clear();
      for (const { controller } of active.values())
        controller.abort(new Error("Runtime candidate inspection stopped."));
      await Promise.allSettled(running);
      active.clear();
      completed.clear();
    },
  };
};
