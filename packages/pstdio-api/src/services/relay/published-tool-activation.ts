import { canonicalJson } from "pstdio-sync-contracts";
import type { ExtensionsRouteDeps } from "../../features/extensions/deps";
import { activatePublishedSet } from "../../features/extensions/publication/activate";
import { openPublishedCatalog, publishedEntries } from "../../features/extensions/publication/catalog";
import { listPublishedChoices } from "../../features/extensions/publication/catalog-access";
import { apiLogger } from "../../lib/logger";

type Selected = Awaited<ReturnType<typeof listPublishedChoices>>;
const revision = (selected: Selected) =>
  canonicalJson(selected.map(({ extensionId, publication, asset }) => ({ extensionId, publication, asset })));

export const createPublishedToolActivation = (input: {
  deps: ExtensionsRouteDeps;
  projectId: string;
  signal: AbortSignal;
  changed?: () => void;
  requiredOwners(ids: string[]): void;
}) => {
  const { deps, projectId, signal } = input;
  let desired: string | undefined;
  let requested = 0;
  let attempted = 0;
  let running: Promise<void> | undefined;
  let failed: { key: string; delay: number; error: string } | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const drain = async () => {
    while (desired !== undefined && !signal.aborted) {
      const candidate = desired;
      attempted = requested;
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
        const selected = await listPublishedChoices(catalog, policy);
        const selection = revision(selected);
        // Local files and enable choices may have changed even when the shared selection did not.
        const entries = publishedEntries(selected);
        await activatePublishedSet(deps, projectId, entries, signal, false, async () => {
          if (revision(await listPublishedChoices(catalog)) !== selection)
            throw new Error("Extension set changed during activation; retry");
        });
        failed = undefined;
      } catch (error) {
        if (signal.aborted) return;
        if (candidate !== desired) continue;
        retryLater(candidate, error);
        return;
      }
      if (requested === attempted) return;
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
        if (requested !== attempted) start();
        input.changed?.();
      });
    input.changed?.();
  };
  return {
    select(key: string) {
      // Local choices can change during activation even if the remote selector did not.
      requested++;
      if (key !== desired) {
        clearTimeout(retry);
        retry = undefined;
        desired = key;
      }
      start();
    },
    retry() {
      requested++;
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
