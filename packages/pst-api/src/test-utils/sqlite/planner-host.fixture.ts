/// <reference lib="es2023.array" />
// Planner targets ES2023 and uses findLast in its migration reader.
// One generated current-schema project. Metadata is immutable during the run.
// This harness calls the host's storage boundary and the extension's real page
// reader in process. Project routes run without a listener, renderer or worker.
import { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_STATUSES, readTicketViewPage, ticketViewIndex } from "planner/testing/records";
import {
  createProjectTable,
  openRecordStore,
  openReservations,
  projectExtensionId,
  sqliteProjects,
} from "pst-db/test-fixtures";
import { type GroupCommit, storageRecordId, typedFieldValue } from "pst-sync/records";
import type { Json, StorageRecordIndex } from "pst-sync-contracts";
import { createResourcesApi } from "../../features/extensions/command-environment/resources";
import { createStorageApi } from "../../features/extensions/command-environment/storage";
import { projectReadApi } from "../project-reads";
import { boardQueries } from "./queries.fixture";

const projectId = "p",
  extensionId = "pstdio.planner";
const owner = { workbenchId: projectId, extensionId };
const instance = projectExtensionId(projectId, extensionId);
const address = (type: string, id: string, key: string) => storageRecordId([type, id, "kv"], key);
const namespace = (key: string) => address("project", projectId, key);
const summary = [
  "id",
  "title",
  "parentId",
  "archived",
  "statusId",
  "tags",
  "createdAt",
  "updatedAt",
  "dependsOn",
  "position",
];
const date = "2026-01-01T00:00:00.000Z";
const schema = ticketViewIndex as StorageRecordIndex;
const numbersPath = (root: string) => join(root, "numbers.sqlite");
type Authority = "local" | "relay";
function allocations(root: string, authority: Authority) {
  return openReservations({
    authority,
    scope: { ...owner, accountId: "account" },
    path: numbersPath(root),
    prefix: "P",
    kind: "ticket",
    first: 7000,
  });
}
function records(root: string, numbers: ReturnType<typeof allocations>, authority: Authority) {
  const project = (value: Json, recordId: string) => {
    const fields: Record<string, Json> = {};
    for (const name of summary) fields[name] = typedFieldValue(value, schema.fields[name]!, recordId) ?? null;
    const { id, position, statusId } = fields;
    if (
      typeof id !== "string" ||
      recordId !== namespace(`ticket:${id}`) ||
      fields.parentId !== null ||
      typeof position !== "string" ||
      typeof statusId !== "string"
    )
      throw Error("Unsupported fixture ticket");
    const saved = numbers.identity(id);
    if (!saved) throw Error("Unknown ticket number");
    fields.shorthand = fields.breadcrumb = saved.shorthand;
    return { position, group: statusId, fields };
  };
  return openRecordStore({
    authority,
    scope: { ...owner, accountId: "account" },
    path: join(root, "records.sqlite"),
    layout: "cards/1",
    project,
    verifyComplete: async () => {
      throw Error("No file service");
    },
  });
}

export function ticket(i: number) {
  const id = `row-${i}`;
  return {
    recordId: namespace(`ticket:${id}`),
    replace: {
      id,
      position: String(i + 1).padStart(8, "0"),
      title: `Card ${i}`,
      statusId: i % 3 === 0 ? "ready" : "backlog",
      parentId: null,
      archived: false,
      createdAt: date,
      updatedAt: date,
      tags: {},
      dependsOn: [],
    },
  };
}

export async function createProject(root: string, count: number, authority: Authority = "relay") {
  if (
    existsSync(numbersPath(root)) ||
    existsSync(join(root, "core.sqlite")) ||
    existsSync(join(root, "records.sqlite"))
  )
    throw Error("Fixture already exists");
  using core = new Database(join(root, "core.sqlite"), { create: true, strict: true });
  createProjectTable(core);
  core.exec(`CREATE TABLE installed(project TEXT,extension TEXT,PRIMARY KEY(project,extension)) WITHOUT ROWID;
 CREATE TABLE definitions(collection TEXT,id TEXT,body TEXT,PRIMARY KEY(collection,id)) WITHOUT ROWID;
 CREATE TABLE kv(key TEXT PRIMARY KEY,value TEXT) WITHOUT ROWID;
 CREATE TABLE migrations(type TEXT,id TEXT,version INTEGER,PRIMARY KEY(type,id)) WITHOUT ROWID`);
  core.transaction(() => {
    core.run("INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES(?,?,?,?,?)", [
      projectId,
      "Generated",
      "P",
      date,
      date,
    ]);
    core.run("INSERT INTO installed VALUES(?,?)", [projectId, extensionId]);
    core.run("INSERT INTO migrations VALUES('project',?,5),('migration','timeline.placements',1)", [projectId]);
    for (const status of DEFAULT_STATUSES)
      core.run("INSERT INTO definitions VALUES('ticket-statuses',?,?)", [status.id, JSON.stringify(status)]);
    for (const key of ["__pstdio-planner:default-statuses-seeded", "__pstdio-planner:default-tags-seeded"])
      core.run("INSERT INTO kv VALUES(?,'true')", [key]);
    core.run("INSERT INTO kv VALUES('timeline.deadlines',?)", [JSON.stringify({ deadlines: [] })]);
  })();
  using numbers = allocations(root, authority);
  using db = records(root, numbers, authority);
  for (let i = 0; i < count; i += 50) {
    await numbers.reserve(Array.from({ length: Math.min(count - i, 50) }, (_, j) => `row-${i + j}`));
    await db.commit({
      operationId: `seed${i}`,
      edits: Array.from({ length: Math.min(count - i, 50) }, (_, j) => ticket(i + j)),
    });
  }
  core.run("INSERT INTO kv VALUES('fixture.owners',?)", [JSON.stringify([numbers.incarnation, db.incarnation])]);
}
type Scope = { scope_type: string; scope_id: string; extension_instance_id: string };
function forProject(scope: Scope) {
  if (scope.extension_instance_id !== instance || scope.scope_type !== "project" || scope.scope_id !== projectId)
    throw Error("Unknown owner");
}

export function openProject(root: string, authority: Authority = "relay") {
  if (!existsSync(join(root, "records.sqlite"))) throw Error("Missing records");
  if (!existsSync(numbersPath(root))) throw Error("Missing numbers");
  const core = new Database(join(root, "core.sqlite"), { readonly: true, strict: true });
  const manifest = (() => {
    try {
      const row = core.query<{ value: string }, []>("SELECT value FROM kv WHERE key='fixture.owners'").get();
      if (!row) throw Error("Incomplete project");
      return row.value;
    } catch (error) {
      core.close();
      throw error;
    }
  })();
  const numbers = (() => {
    try {
      return allocations(root, authority);
    } catch (error) {
      core.close();
      throw error;
    }
  })();
  const db = (() => {
    try {
      const owner = records(root, numbers, authority);
      if (manifest !== JSON.stringify([numbers.incarnation, owner.incarnation])) {
        owner.close();
        throw Error("Mismatched project files");
      }
      return owner;
    } catch (err) {
      numbers.close();
      core.close();
      throw err;
    }
  })();
  const { api, work } = projectReadApi(sqliteProjects(core));
  const installed = (id: string, extension: string) =>
    work.canRead(id) &&
    Boolean(
      core
        .query(
          "SELECT 1 FROM installed JOIN projects ON id=project WHERE project=? AND extension=? AND deleted_at IS NULL",
        )
        .get(id, extension),
    );
  const check = () => {
    if (!work.canRead(projectId)) throw Error("Unavailable owner");
  };
  const service = {
    recordId: address,
    watch: (receive: (change: typeof owner & { recordIds: string[] }) => void) =>
      db.commands.watch((recordIds) => {
        if (work.canRead(projectId)) receive({ ...owner, recordIds });
      }),
    async getKv(scope: Scope, key: string) {
      check();
      forProject(scope);
      const row = core.query<{ value: string }, [string]>("SELECT value FROM kv WHERE key=?").get(key);
      if (!row) throw Error("Unknown fixture setting");
      return { value_json: JSON.parse(row.value) };
    },
    async migrate(scope: Scope, version: number) {
      check();
      if (
        scope.extension_instance_id !== instance ||
        !core
          .query("SELECT 1 FROM migrations WHERE type=? AND id=? AND version=?")
          .get(scope.scope_type, scope.scope_id, version)
      )
        throw Error("Unsupported migration");
    },
    async open(input: { owner: typeof owner }) {
      if (input.owner.extensionId !== extensionId || input.owner.workbenchId !== projectId)
        throw Error("Unknown owner");
      return {
        scopedRecords(type: string, id: string) {
          if (type !== "project" || id !== projectId) throw Error("Unsupported scope");
          const save = (group: GroupCommit) => {
            for (const edit of group.edits) {
              const status = edit.set?.["/statusId"];
              if (
                !edit.recordId.startsWith(namespace("ticket:").slice(0, -2)) ||
                Object.keys(edit).some((key) => !["recordId", "expectedRevision", "set"].includes(key)) ||
                Object.keys(edit.set ?? {}).length !== 1 ||
                !DEFAULT_STATUSES.some((option) => option.id === status)
              )
                throw Error("Unsupported fixture edit");
            }
          };
          return {
            outcome: async (id: string) => {
              check();
              return db.commands.outcome(id);
            },
            read: async (id: string) => {
              check();
              return db.read(id);
            },
            ...boardQueries(db, core, owner, check),
            commit: async () => {
              throw Error("Unsupported unconditional save");
            },
            commitIfCurrent: async (group: Parameters<typeof db.commands.commitIfCurrent>[0]) => {
              check();
              save(group);
              return work.run(projectId, () => db.commands.commitIfCurrent(group));
            },
          };
        },
      };
    },
  };
  const deps = {
    // The local fixture has no managed publication service. Never grant
    // permission for a write that needs it.
    accountService: {
      readCachedManagedProjectPolicy: async () => {
        throw Error("Unsupported publication check");
      },
    },
    extensionResourceSequencesService: {
      allocate: async (input: { kind: string; prefix: string; idPrefix?: string }) => {
        check();
        if (input.kind !== "ticket" || input.prefix !== "P") throw Error("Unsupported declaration");
        return work.run(projectId, () => numbers.allocate(input.idPrefix));
      },
      identity: async ({ id }: { id: string }) => {
        check();
        return numbers.identity(id);
      },
    },
    extensionStorageService: service,
    extensionService: {
      getProjectExtensionInstance: async (id: string, key: string) =>
        key === instance && installed(id, extensionId) ? { installedSource: { extension_id: extensionId } } : null,
    },
    extensionRuntimeCatalog: {
      get: async () => ({
        runtime: {
          resourceKinds: [{ extensionId, localId: "ticket", contribution: { prefix: "P" } }],
          extensions: [{ id: extensionId, definition: {} }],
        },
      }),
    },
  };
  return {
    api,
    work,
    connect(id: string, extension: string) {
      if (id !== projectId || extension !== extensionId || !installed(id, extension)) throw Error("Unknown owner");
      const access = board(deps);
      return {
        ...access,
        resources: createResourcesApi(deps as unknown as Parameters<typeof createResourcesApi>[0], {
          projectId,
          extensionId,
        }),
        // Only generated ticket creation. Never let a caller provide derived identity fields.
        saveNew: async (id: string) => {
          check();
          if (!numbers.identity(id)) throw Error("Unknown ticket number");
          const recordId = namespace(`ticket:${id}`);
          const replace = { ...ticket(0).replace, id, position: id };
          return work.run(projectId, async () => {
            if (!(await db.appendAtRevision({ operationId: id, edits: [{ recordId, replace }] }, db.revision())))
              throw Error("Concurrent change");
          });
        },
        page: async (status?: string) => {
          check();
          return access.page(status);
        },
      };
    },
    pending: db.pending,
    reservations: numbers.pending,
    [Symbol.dispose]() {
      db.close();
      numbers.close();
      core.close();
    },
  };
}

export function board(deps: unknown) {
  const storage = createStorageApi(deps as Parameters<typeof createStorageApi>[0], {
    extensionId,
    extensionInstanceId: instance,
    projectId,
  });
  const ctx = {
    storage,
    projectId,
    extensionId,
    settings: { all: async () => ({}) },
    resources: {},
    files: {},
  } as unknown as Parameters<typeof readTicketViewPage>[0];
  const page = async (status?: string) => {
    const fields = ["title", "statusId"];
    const answer = await readTicketViewPage(
      ctx,
      { page: { search: "", offset: 0, fields, limit: 50 } },
      status ? { where: { field: "statusId", op: "eq", value: status } } : {},
      fields,
      false,
    );
    return answer.result;
  };
  return { page, storage };
}
