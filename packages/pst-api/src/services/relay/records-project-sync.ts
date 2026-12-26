import { createDocumentRelayConnection, type LiveConnection } from "pst-sync/relay";
import { announceProjectCompositionChange } from "../../features/projects/project-composition";
import { historyOwnerKey } from "../core-records/history/identity";
import { createCoreProjectInfo } from "../core-records/project-info";
import type { RecordsService, RecordsSpaceConnection } from "../records/types";
import type { RelayDeps } from "./deps";
import { createNativeDocumentChannel } from "./native-document-channel";
import { fetchNativeSyncSpaces } from "./native-relay-access";
import { reconcileProjectInfo } from "./project-info-owner";
import { createPublishedToolActivation } from "./published-tool-activation";
import type { RelayWorkbench } from "./runtime";

const incomplete = () => ({
  firstDownloaded: false,
  downloaded: false,
  pending: false,
  pendingItems: 0,
  needsAttention: false,
  connected: false,
  busy: false,
});

/** A shared socket/access generation owns the two Records files; no legacy stream owner starts here. */
export const startRecordsProjectSync = (input: {
  config: RelayWorkbench;
  deps: RelayDeps;
  records: RecordsService;
  access: () => Promise<{ token: string; expiresAt: string }>;
  live: LiveConnection;
  signal: AbortSignal;
  statusChanged(): void;
}) => {
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, input.signal]);
  let spaces: RecordsSpaceConnection[] = [];
  const checkedFolders = new Set<string>();
  let lease: AbortSignal | undefined;
  let projection = Promise.resolve();
  let tools: ReturnType<typeof createPublishedToolActivation> | undefined;
  let binding: AbortController | undefined;
  let selection = 0;
  let applied = -1;
  const refreshTools = () => {
    if (!tools || lease?.aborted || applied === selection || !spaces[0]?.status().downloaded) return;
    applied = selection;
    tools.select(String(selection));
  };
  const reconcile = (active: AbortSignal) =>
    reconcileProjectInfo(
      { ...input.deps, projectInfoService: createCoreProjectInfo(input.records, active) },
      input.config.workbenchId,
      checkedFolders,
      active,
    );
  const stopChanges = input.records.subscribeProjectChanges((event) => {
    if (event.projectId !== input.config.workbenchId || !lease || lease.aborted) return;
    if (event.origin === "reset" || (event.origin === "remote" && event.kinds.includes("core/published-extension"))) {
      selection++;
      refreshTools();
    }
    if (!event.kinds.includes("core/project") || !spaces[0]?.status().downloaded) return;
    const active = lease;
    projection = projection
      .then(async () => {
        active.throwIfAborted();
        await reconcile(active);
        active.throwIfAborted();
        if (event.origin !== "local") announceProjectCompositionChange(input.deps, input.config.workbenchId);
      })
      .catch(() => {
        if (!active.aborted) connection.wake();
      });
  });
  // Activity typing and editor presence share the project socket, independent of durable Records jobs.
  const presence = createNativeDocumentChannel({
    projectId: input.config.workbenchId,
    deviceId: input.config.environmentId,
    live: input.deps.nativeDocuments.live,
    channel: input.live,
  });
  const closeSpaces = async () => {
    presence.clearSpace();
    const previous = spaces;
    spaces = [];
    binding?.abort();
    const previousTools = tools;
    tools = undefined;
    const results = await Promise.allSettled([...previous.map((space) => space.disconnect()), previousTools?.done()]);
    const failures = results.filter((result) => result.status === "rejected").map((result) => result.reason);
    if (failures.length) throw new AggregateError(failures, "Records project connection cleanup failed");
  };
  const history = input.deps.personalHistoryService?.attachRecords?.({
    projectId: input.config.workbenchId,
    owner: { managerOrigin: input.config.managerOrigin, accountId: input.config.userId ?? input.config.accountId },
    signal,
  });
  const connection = createDocumentRelayConnection({
    origin: input.config.relayOrigin,
    projectId: input.config.workbenchId,
    access: input.access,
    live: input.live,
    signal,
    // The child transports subscribe to their actual Records documents. This owner refreshes keys only.
    acceptsChange: () => false,
    synchronize: async (attempt) => {
      await closeSpaces();
      lease = attempt;
      const keys = await fetchNativeSyncSpaces({
        ...input.config,
        credential: input.config.renewalGrant,
        signal: attempt,
      });
      attempt.throwIfAborted();
      presence.setSpace(keys.project);
      const common = {
        projectId: input.config.workbenchId,
        origin: input.config.relayOrigin,
        access: input.access,
        live: input.live,
        signal: attempt,
        onStatusChange: input.statusChanged,
      };
      const results = await Promise.allSettled([
        input.records.connectSpace({
          ...common,
          syncSpace: keys.project,
          onStatusChange() {
            if (attempt.aborted || lease !== attempt) return;
            refreshTools();
            input.statusChanged();
          },
        }),
        input.records.connectSpace({
          ...common,
          syncSpace: keys.personal,
          onChange(event) {
            if (event.origin === "local" || !event.kinds.includes("core/seen") || attempt.aborted) return;
            input.deps.eventBus.emit("extension_events", "set", {
              id: crypto.randomUUID(),
              projectId: input.config.workbenchId,
              eventId: "pstdio.event.resource-seen-changed",
            });
          },
          space: {
            type: "private",
            userId: historyOwnerKey({
              managerOrigin: input.config.managerOrigin,
              accountId: input.config.userId ?? input.config.accountId,
            }),
          },
        }),
      ]);
      spaces = results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
      const failure = results.find((result) => result.status === "rejected");
      if (failure?.status === "rejected") {
        await closeSpaces();
        throw failure.reason;
      }
      attempt.throwIfAborted();
      // Project Records already carry every owner. Reconcile even an unchanged
      // selection once per binding, but never activate an incomplete download.
      binding = new AbortController();
      tools = createPublishedToolActivation({
        deps: input.deps,
        projectId: input.config.workbenchId,
        signal: AbortSignal.any([attempt, binding.signal]),
        changed: input.statusChanged,
      });
      selection++;
      refreshTools();
      if (spaces[0]?.status().downloaded) await reconcile(attempt);
      input.statusChanged();
    },
    onStatusChange: input.statusChanged,
  });
  return {
    close: () => controller.abort(),
    done: connection.done.finally(async () => {
      stopChanges();
      const stopped = await Promise.allSettled([closeSpaces(), presence.close(), projection, history?.close()]);
      const failures = stopped.filter((result) => result.status === "rejected").map((result) => result.reason);
      if (failures.length) throw new AggregateError(failures, "Records relay shutdown failed");
    }),
    toolSetup: () => tools?.status(),
    retry: connection.retry,
    restart: connection.restart,
    prepareRetry: connection.prepareRetry,
    async continueFromThisDevice(source: "private" | "records", id: string) {
      const active = lease;
      const space = spaces[source === "records" ? 0 : 1];
      if (!space || !active || active.aborted) throw new Error("Project connection expired");
      try {
        await space.continueFromThisDevice(id);
        active.throwIfAborted();
        if (source === "records" && space.status().downloaded) {
          refreshTools();
          await reconcile(active);
        }
      } finally {
        input.statusChanged();
      }
    },
    spaceStatuses: () => [spaces[0]?.status() ?? incomplete(), spaces[1]?.status() ?? incomplete()],
    async status() {
      const statuses = [spaces[0]?.status() ?? incomplete(), spaces[1]?.status() ?? incomplete()];
      return {
        ...connection.status(),
        needsAttention:
          tools?.status()?.state === "needs-attention" || statuses.some((status) => status.needsAttention),
      };
    },
  };
};
