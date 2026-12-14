import { existsSync } from "node:fs";
import { canonicalJson } from "pstdio-sync-contracts";
import type { ExtensionsRouteDeps } from "../../features/extensions/deps";
import { activatePublishedSet } from "../../features/extensions/publication/activate";
import { openPublishedCatalog, publishedEntries } from "../../features/extensions/publication/catalog";
import { publicationRemovalPlans } from "../../features/extensions/publication/effective-set";
import { selectPublicationSource } from "../../features/extensions/publication/prepare-activation";
import { apiLogger } from "../../lib/logger";

type Selected = Awaited<ReturnType<Awaited<ReturnType<typeof openPublishedCatalog>>["list"]>>;
const revision = (selected: Selected) =>
  canonicalJson(selected.map(({ recordId, value, asset }) => ({ recordId, value, asset })));

export const createPublishedToolActivation = (input: {
  deps: ExtensionsRouteDeps;
  projectId: string;
  signal: AbortSignal;
  changed?: () => void;
  requiredOwners(ids: string[]): void;
}) => {
  const { deps, projectId, signal } = input;
  let desired: string | undefined;
  let attempted: string | undefined;
  let applied: string | undefined;
  let running: Promise<void> | undefined;
  let failed: { key: string; delay: number; error: string } | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const needsActivation = async (
    key: string,
    selected: Selected,
    policy: Parameters<typeof publicationRemovalPlans>[3],
  ) => {
    // Required packages are excluded from the ordinary catalog. Revalidate their local bytes on catch-up.
    if (key !== applied || policy.some(({ required }) => required)) return true;
    if (selected.length) {
      const installed = await deps.extensionService.listProjectExtensionInstances(projectId);
      for (const { recordId } of selected) {
        const source = selectPublicationSource(
          installed.filter(({ installedSource }) => installedSource.extension_id === recordId),
        );
        if (!source || !existsSync(source.installedSource.source_path)) return true;
      }
    }
    // A publish and deletion while offline can leave the visible set unchanged.
    const ids = new Set(selected.map(({ recordId }) => recordId));
    return (await publicationRemovalPlans(deps, projectId, ids, policy, signal)).length > 0;
  };

  const drain = async () => {
    while (desired !== undefined && !signal.aborted) {
      const candidate = desired;
      attempted = candidate;
      try {
        const catalog = await openPublishedCatalog(deps, projectId, signal);
        const policy = await catalog.readPolicy();
        signal.throwIfAborted();
        input.requiredOwners(
          policy
            .filter(({ required }) => required)
            .map(({ extensionId }) => extensionId)
            .sort(),
        );
        const selected = await catalog.list(policy);
        const selection = revision(selected);
        const key = canonicalJson([selection, policy]);
        if (await needsActivation(key, selected, policy)) {
          const entries = publishedEntries(selected);
          await activatePublishedSet(deps, projectId, entries, signal, false, async () => {
            if (revision(await catalog.list()) !== selection)
              throw new Error("Extension set changed during activation");
          });
          applied = key;
        }
        failed = undefined;
      } catch (error) {
        if (signal.aborted) return;
        if (candidate !== desired) continue;
        retryLater(candidate, error);
        return;
      }
      if (candidate === desired) return;
    }
  };

  const retryLater = (key: string, error: unknown) => {
    const delay = failed?.key === key ? Math.min(failed.delay * 2, 60 * 60_000) : 30_000;
    failed = { key: key, delay, error: error instanceof Error ? error.message : String(error) };
    apiLogger.warn(
      { event: "relay.publication.activation_failed", workbenchId: projectId, err: error },
      "Published tools could not be activated",
    );
    retry = setTimeout(() => {
      retry = undefined;
      start();
    }, delay);
  };

  const start = () => {
    if (running || retry || desired === undefined || signal.aborted) return;
    running = Promise.resolve()
      .then(drain)
      .finally(() => {
        running = undefined;
        if (desired !== attempted) start();
        input.changed?.();
      });
    input.changed?.();
  };
  return {
    select(key: string) {
      if (key !== desired) {
        clearTimeout(retry);
        retry = undefined;
        desired = key;
      }
      start();
    },
    retry() {
      clearTimeout(retry);
      retry = undefined;
      start();
    },
    status() {
      if (running) return { state: "setting-up" as const };
      if (failed && failed.key === desired) return { state: "needs-attention" as const, error: failed.error };
    },
    async done() {
      clearTimeout(retry);
      await running;
    },
  };
};
