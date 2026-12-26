import { Database, type SQLQueryBindings } from "bun:sqlite";
import { spyOn } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openSqliteDatabase } from "pst-db/sqlite";
import { jsonSchema } from "pst-sync-contracts";
import { EventBus } from "../../../features/sync/event-bus";
import { createSqliteAppRecordsState } from "../../../sqlite-app-records-state";
import { createPersonalIdentity } from "../../personal-history/identity";
import { createProjectWork } from "../../project-work";
import { requestHash } from "../../records/identity";
import { historyItemId, historyOwnerKey } from "./identity";
import { historyWorkspaceSchema } from "./kinds";

export const workspacePrincipal = { managerOrigin: "https://manager.example", accountId: "alice" };

/** Record actual executed Model SQL/bindings without replacing query behavior or forcing an access path. */
export const traceWorkspaceQueries = () => {
  const traces: { sql: string; bindings: SQLQueryBindings[] }[] = [];
  const original = Database.prototype.prepare;
  const restores: (() => void)[] = [];
  const spy = spyOn(Database.prototype, "prepare").mockImplementation(function <
    T,
    P extends SQLQueryBindings | SQLQueryBindings[],
  >(this: Database, sql: string, params?: P) {
    const statement = original.bind(this)<T, P>(sql, params);
    if (/^SELECT item,.* AS f0,.* AS t0,.* FROM rm_rows_[a-f0-9]+ WHERE/.test(sql)) {
      const all = statement.all.bind(statement);
      const call = spyOn(statement, "all").mockImplementation((...bindings) => {
        traces.push({ sql, bindings: [...bindings] });
        return all(...bindings);
      });
      restores.push(() => call.mockRestore());
    }
    return statement;
  });
  return {
    traces,
    close() {
      spy.mockRestore();
      for (const restore of restores) restore();
    },
  };
};

export const workspaceReadsFixture = async (options: { withoutCatalog?: boolean } = {}) => {
  const home = await mkdtemp(join(tmpdir(), "history-workspace-reads-"));
  const eventBus = new EventBus();
  const native = new Set<() => void>();
  let accountId: string | null = "alice";
  let deviceId = "receiver";
  let statusBarrier: Promise<void> | undefined;
  let statusStarted: (() => void) | undefined;
  const identity = createPersonalIdentity({
    account: {
      watch(listener) {
        native.add(listener);
        return () => native.delete(listener);
      },
      async status() {
        statusStarted?.();
        await statusBarrier;
        return {
          login: accountId
            ? { ...workspacePrincipal, accountId, deviceId, relayOrigin: "https://relay.example" }
            : null,
          cloudProjects: [],
          cloudProjectsLoaded: true,
          features: null,
        };
      },
    },
    eventBus,
    changed: () => {},
  });
  await identity.read();
  const work = createProjectWork();
  let runtimeReads = 0;
  let connection = openSqliteDatabase({ home, experimental: true });
  const create = () => {
    const state = createSqliteAppRecordsState({
      db: connection.db,
      home,
      storageRoot: join(home, "storage"),
      deviceId: "receiver",
      eventBus,
      identity: () => identity,
      cleanup: {
        onCleanupError: (error) => {
          throw error;
        },
        onRepaired: () => {},
      },
    });
    if (!options.withoutCatalog)
      state.extensionBindings.storage.attachCatalog({
        get recordModelDeclarations(): never {
          runtimeReads++;
          throw new Error("History reads cannot depend on the extension catalog");
        },
      });
    return state;
  };
  let state = create();
  state.local.projects.create({ id: "p", name: "Project" });
  const template = state.local.workspaces.create({
    id: "template",
    project_id: "p",
    name: "Template",
    workspace_shorthand: "TEMPLATE",
  });
  const readers = new Set<ReturnType<typeof state.manager.core.historyWorkspaceReads>>();
  const owner = (projectId = "p", principal = workspacePrincipal) => ({
    projectId,
    ownerId: "core",
    space: { type: "private" as const, userId: historyOwnerKey(principal) },
  });
  return {
    home,
    identity,
    work,
    eventBus,
    owner,
    recordFile: (projectId = "p") =>
      join(home, "records", projectId, `private-${requestHash(historyOwnerKey(workspacePrincipal))}.db`),
    get state() {
      return state;
    },
    get runtimeReads() {
      return runtimeReads;
    },
    get nativeWatches() {
      return native.size;
    },
    reader(signal?: AbortSignal) {
      const reader = state.manager.core.historyWorkspaceReads({ identity, projectWork: work, signal });
      readers.add(reader);
      return reader;
    },
    async snapshot(
      id: string,
      options: {
        device?: string;
        project?: string;
        principal?: typeof workspacePrincipal;
        shorthand?: string;
        name?: string;
        archived?: boolean;
        deletedAt?: string | null;
      } = {},
    ) {
      const projectId = options.project ?? "p";
      if (!state.local.projects.get(projectId)) state.local.projects.create({ id: projectId, name: projectId });
      const deviceId = options.device ?? "sender";
      const principal = options.principal ?? workspacePrincipal;
      const value = historyWorkspaceSchema.parse({
        projectId,
        userId: historyOwnerKey(principal),
        deviceId,
        entityId: id,
        revision: 1,
        updatedAt: template.updated_at,
        archived: options.archived ?? false,
        row: {
          ...template,
          id,
          project_id: projectId,
          name: options.name ?? id,
          workspace_shorthand: options.shorthand ?? "WS1",
          archived: options.archived ?? false,
          deleted_at: options.deletedAt ?? null,
        },
        startupLog: null,
      });
      const records = state.manager.records.forOwner(owner(projectId, principal));
      const recordId = historyItemId("workspace", deviceId, id);
      const put = async (next = value) => {
        const replace = jsonSchema.parse(next);
        if (!replace || typeof replace !== "object" || Array.isArray(replace))
          throw new Error("Workspace fixture requires an object snapshot");
        return records.commit({
          operationId: crypto.randomUUID(),
          edits: [{ id: recordId, kind: "history-workspace", replace }],
        });
      };
      await put();
      return { value, recordId, records, put };
    },
    holdStatus(next = accountId, device = deviceId) {
      accountId = next;
      deviceId = device;
      const entered = Promise.withResolvers<void>();
      const released = Promise.withResolvers<void>();
      statusStarted = entered.resolve;
      statusBarrier = released.promise;
      for (const listener of [...native]) listener();
      return {
        entered: entered.promise,
        release() {
          statusBarrier = undefined;
          statusStarted = undefined;
          released.resolve();
        },
      };
    },
    async reopen() {
      for (const reader of readers) await reader.close();
      readers.clear();
      await state.close();
      connection.close();
      connection = openSqliteDatabase({ home, experimental: true });
      state = create();
    },
    async close() {
      const failures: unknown[] = [];
      for (const close of [
        ...[...readers].map((reader) => () => reader.close()),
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
      if (failures.length) throw new AggregateError(failures, "Workspace reader fixture cleanup failed");
    },
  };
};
