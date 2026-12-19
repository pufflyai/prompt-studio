import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Records, RecordView } from "pstdio-api-contracts/extension-kernel";
import { openSqliteDatabase } from "pstdio-db/sqlite";
import { EventBus } from "./features/sync/event-bus";
import { historyItemId, historyOwnerKey } from "./services/core-records/history/identity";
import type { PrivateRecordOwner } from "./services/core-records/preferences-store";
import { createPersonalIdentity } from "./services/personal-history/identity";
import { createProjectWork } from "./services/project-work";
import type { RecordsOwner } from "./services/records/types";
import { createSqliteAppRecordsState } from "./sqlite-app-records-state";

export const historyPrincipal = { managerOrigin: "https://manager.example", accountId: "alice" };

export const appHistoryFixture = async (initial: string | null = "alice") => {
  const home = await mkdtemp(join(tmpdir(), "app-history-publication-"));
  const connection = openSqliteDatabase({ home, experimental: true });
  const eventBus = new EventBus();
  const native = new Set<() => void>();
  let accountId = initial;
  let shared: ReturnType<typeof createPersonalIdentity> | undefined;
  const state = createSqliteAppRecordsState({
    db: connection.db,
    home,
    storageRoot: join(home, "storage"),
    deviceId: "device-a",
    eventBus,
    identity: () => shared,
    runtime: () => undefined,
    cleanup: {
      onCleanupError: (error) => {
        throw error;
      },
      onRepaired: () => {},
    },
  });
  const identity = createPersonalIdentity({
    account: {
      watch(listener) {
        native.add(listener);
        return () => native.delete(listener);
      },
      status: async () => ({
        login: accountId
          ? { ...historyPrincipal, accountId, deviceId: "device-a", relayOrigin: "https://relay.example" }
          : null,
        cloudProjects: [],
        cloudProjectsLoaded: true,
        features: null,
      }),
    },
    eventBus,
    changed: () => {},
  });
  shared = identity;
  state.local.projects.create({ id: "p", name: "Project" });
  await state.app.recover();
  const work = createProjectWork();
  let subscriptions = 0;
  const subscribe = state.app.observeHistoryChanges;
  state.app.observeHistoryChanges = (listener) => {
    subscriptions++;
    const stop = subscribe(listener);
    return () => {
      subscriptions--;
      stop();
    };
  };
  const reconciled: string[] = [];
  const reconcile = state.manager.core.history.reconcile;
  state.manager.core.history.reconcile = (...args) => {
    reconciled.push(args[0]);
    return reconcile(...args);
  };
  let leaseTap: ((lease: PrivateRecordOwner | undefined) => void | Promise<void>) | undefined;
  let beforeCommit:
    | ((owner: RecordsOwner, request: Parameters<Records["commit"]>[0]) => void | Promise<void>)
    | undefined;
  const forOwner = state.manager.records.forOwner;
  state.manager.records.forOwner = (owner) => {
    const records = forOwner(owner);
    return {
      ...records,
      async commit(request) {
        await beforeCommit?.(owner, request);
        return records.commit(request);
      },
    };
  };
  const observedState = {
    ...state,
    privateOwner: async () => {
      const lease = await state.privateOwner();
      if (leaseTap) await leaseTap(lease);
      return lease;
    },
  };
  type Owner = ReturnType<typeof import("./app-history-publication").createAppHistoryPublication>;
  const owners = new Set<Owner>();
  const readers = new Set<() => Promise<void>>();
  const errors: unknown[] = [];
  const owner = (projectId = "p") => ({
    projectId,
    ownerId: "core",
    space: { type: "private" as const, userId: historyOwnerKey(historyPrincipal) },
  });
  return {
    home,
    state,
    identity,
    work,
    reconciled,
    errors,
    owner,
    get watches() {
      return native.size;
    },
    get subscriptions() {
      return subscriptions;
    },
    async changeIdentity(next = accountId) {
      accountId = next;
      for (const listener of [...native]) listener();
      await identity.read();
    },
    tapLease(callback: typeof leaseTap) {
      leaseTap = callback;
    },
    beforeCommit(callback: typeof beforeCommit) {
      beforeCommit = callback;
    },
    async scheduler(
      options: Partial<Parameters<typeof import("./app-history-publication").createAppHistoryPublication>[0]> = {},
    ) {
      const { createAppHistoryPublication } = await import("./app-history-publication");
      const instance = createAppHistoryPublication({
        state: observedState,
        identity,
        projectWork: work,
        deviceId: "device-a",
        onError: (error) => errors.push(error),
        ...options,
      });
      owners.add(instance);
      return instance;
    },
    async descriptor(id: string, projectId = "p") {
      const stopped = new Error("Ordinary insert stopped");
      try {
        await state.app.workspacesDBService.createStandalone({ id, project_id: projectId, name: id }, async () => {
          throw stopped;
        });
      } catch (error) {
        if (error !== stopped) throw error;
      }
    },
    async file(id: string, contents: string) {
      const bytes = Buffer.from(contents);
      const path = join(home, id);
      await writeFile(path, bytes);
      return state.local.files.insert({
        id,
        project_id: "p",
        file_name: id,
        file_kind: "session",
        storage_path: path,
        size_bytes: bytes.length,
        hash: createHash("sha256").update(bytes).digest("hex"),
        mime_type: "application/json",
      });
    },
    waitRecord(
      kind: "session" | "workspace",
      id: string,
      matches: (record: RecordView | undefined) => boolean,
      projectId = "p",
    ) {
      const result = Promise.withResolvers<RecordView | undefined>();
      let closed = false;
      const reads = new Set<Promise<void>>();
      const read = () => {
        if (closed) return;
        const job = state.manager.records
          .forOwner(owner(projectId))
          .get(historyItemId(kind, "device-a", id))
          .then((record) => {
            if (!closed && matches(record)) result.resolve(record);
          }, result.reject);
        reads.add(job);
        void job.then(() => reads.delete(job));
      };
      const stop = state.manager.records.subscribeSpaceChanges(projectId, read);
      const close = async () => {
        closed = true;
        stop();
        await Promise.allSettled([...reads]);
        readers.delete(close);
      };
      readers.add(close);
      read();
      return { promise: result.promise, close };
    },
    async retire(instance: Owner) {
      try {
        await instance.close();
      } finally {
        owners.delete(instance);
      }
    },
    async close() {
      const failures: unknown[] = [];
      for (const close of [
        ...readers,
        ...[...owners].map((instance) => () => instance.close()),
        () => state.close(),
        () => identity.close(),
      ]) {
        try {
          await close();
        } catch (error) {
          failures.push(error);
        }
      }
      connection.close();
      await rm(home, { recursive: true, force: true });
      if (failures.length) throw new AggregateError(failures, "App history fixture cleanup failed");
    },
  };
};
