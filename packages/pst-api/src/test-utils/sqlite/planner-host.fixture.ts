/// <reference lib="es2023.array" />
// Planner targets ES2023 and uses findLast in its migration reader.
// One generated current-schema project. Only the project shell is immutable.
// This harness calls the host's storage boundary and the extension's real page
// reader in process. Project routes run without a listener, renderer or worker.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { readTicketViewPage, ticketViewIndex } from "planner/testing/records";
import { openCore, openRecordStore, openReservations, projectExtensionId } from "pst-db/test-fixtures";
import { type GroupCommit, storageRecordId, typedFieldValue } from "pst-sync/records";
import type { Json, StorageRecordIndex } from "pst-sync-contracts";
import { createResourcesApi } from "../../features/extensions/command-environment/resources";
import { createStorageApi } from "../../features/extensions/command-environment/storage";
import { publishedOwner } from "../../features/extensions/publication/catalog";
import { coreServices } from "./core-services.fixture";
import { checkMetadata, seedMetadata, statusAddress, summary, unpublished, validateMetadata } from "./metadata.fixture";
import { boardQueries } from "./queries.fixture";

const projectId = "p",
  extensionId = "pstdio.planner";
const owner = { workbenchId: projectId, extensionId };
const instance = projectExtensionId(projectId, extensionId);
const address = (type: string, id: string, key: string) => storageRecordId([type, id, "kv"], key);
const namespace = (key: string) => address("project", projectId, key);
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
export function projectCard(identity: (id: string) => { shorthand: string } | null) {
  return (value: Json, recordId: string) => {
    if (validateMetadata(recordId, value)) return;
    const fields: Record<string, Json> = {};
    for (const name of summary) {
      const field = typedFieldValue(value, schema.fields[name]!, recordId);
      if (field !== undefined) fields[name] = field;
    }
    const { id, position, statusId } = fields;
    if (
      typeof id !== "string" ||
      recordId !== namespace(`ticket:${id}`) ||
      fields.parentId != null ||
      typeof fields.createdInstant !== "number" ||
      typeof fields.createdAt !== "string" ||
      fields.createdAt.length === 10 ||
      fields.blockedReason != null ||
      typeof position !== "string" ||
      typeof statusId !== "string"
    )
      throw Error("Unsupported fixture ticket");
    const saved = identity(id);
    if (!saved) throw Error("Unknown ticket number");
    fields.shorthand = fields.breadcrumb = saved.shorthand;
    return { position, group: statusId, fields };
  };
}
function records(root: string, numbers: ReturnType<typeof allocations>, authority: Authority) {
  return openRecordStore({
    authority,
    scope: { ...owner, accountId: "account" },
    path: join(root, "records.sqlite"),
    layout: "cards/2",
    project: projectCard(numbers.identity),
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

interface Seed {
  ticket: (i: number) => { recordId: string; replace: Json };
  tags: { id: string; sortOrder: number }[];
}
export async function createProject(root: string, count: number, authority: Authority = "relay", seed?: Seed) {
  return initialize(root, count, authority, seed);
}

export async function createImportShell(root: string) {
  return initialize(root, undefined, "local");
}

async function initialize(root: string, count: number | undefined, authority: Authority, seed?: Seed) {
  if (
    existsSync(numbersPath(root)) ||
    existsSync(join(root, "core.sqlite")) ||
    existsSync(join(root, "records.sqlite"))
  )
    throw Error("Fixture already exists");
  using home = openCore(root, "create");
  const core = home.db;
  core.exec(` CREATE TABLE manifest(singleton INTEGER PRIMARY KEY CHECK(singleton=1),owners TEXT NOT NULL);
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
  })();
  using numbers = allocations(root, authority);
  using db = records(root, numbers, authority);
  if (count === undefined) return;
  await seedMetadata(db, instance, seed?.tags);
  for (let i = 0; i < count; i += 50) {
    await numbers.reserve(Array.from({ length: Math.min(count - i, 50) }, (_, j) => `row-${i + j}`));
    await db.commit({
      operationId: `seed${i}`,
      edits: Array.from({ length: Math.min(count - i, 50) }, (_, j) => (seed?.ticket ?? ticket)(i + j)),
    });
  }
  core.run("INSERT INTO manifest VALUES(1,?)", [JSON.stringify([numbers.incarnation, db.incarnation])]);
}
type Scope = { scope_type: string; scope_id: string; extension_instance_id: string };
function forProject(scope: Scope) {
  if (scope.extension_instance_id !== instance || scope.scope_type !== "project" || scope.scope_id !== projectId)
    throw Error("Unknown owner");
}

function isTicketProbe(id: string) {
  const [type, scope, area, name, key, ...rest] = JSON.parse(id);
  return (
    type === "project" &&
    scope === projectId &&
    name === "tickets" &&
    !rest.length &&
    ((area === "collection" && typeof key === "string" && key) || (area === "collection-moved" && key === undefined))
  );
}

function isTicket(id: string) {
  try {
    const key = JSON.parse(id)[3];
    return typeof key === "string" && key.startsWith("ticket:") && key.length > 7 && namespace(key) === id;
  } catch {
    return false;
  }
}

const supportedMove = (group: GroupCommit) => {
  for (const edit of group.edits) {
    if (
      edit.replace &&
      typeof edit.replace === "object" &&
      !Array.isArray(edit.replace) &&
      isTicket(edit.recordId) &&
      Object.keys(edit).every((key) => ["recordId", "replace", "expectedRevision"].includes(key)) &&
      typeof edit.replace.statusId === "string" &&
      typeof edit.replace.updatedAt === "string" &&
      Number.isFinite(Date.parse(edit.replace.updatedAt)) &&
      new Date(edit.replace.updatedAt).toISOString() === edit.replace.updatedAt
    )
      continue;
    const status = edit.set?.["/statusId"];
    if (
      !isTicket(edit.recordId) ||
      Object.keys(edit).some((key) => !["recordId", "expectedRevision", "set"].includes(key)) ||
      Object.keys(edit.set ?? {}).length !== 1 ||
      typeof status !== "string"
    )
      throw Error("Unsupported fixture edit");
  }
};
// The actual command replaces the whole stored ticket. Compare under
// the owner revision guard so only status and update time may change.
function validateMove(db: ReturnType<typeof records>, request: GroupCommit) {
  for (const edit of request.edits) {
    let status = edit.set?.["/statusId"];
    if (edit.replace && typeof edit.replace === "object" && !Array.isArray(edit.replace)) {
      const current = db.value(edit.recordId);
      const { statusId, updatedAt } = edit.replace;
      if (
        !current ||
        typeof current !== "object" ||
        !isDeepStrictEqual(edit.replace, { ...current, statusId, updatedAt })
      )
        throw Error("Unsupported fixture edit");
      status = statusId;
    }
    if (!db.value(statusAddress(String(status)))) throw Error("Unsupported fixture edit");
  }
}
type Prepare = (group: GroupCommit, before: Json | undefined) => Promise<string | undefined>;

export function openProject(root: string, authority: Authority = "relay") {
  if (!existsSync(join(root, "records.sqlite"))) throw Error("Missing records");
  if (!existsSync(numbersPath(root))) throw Error("Missing numbers");
  const home = openCore(root, "existing");
  const core = home.db;
  const manifest = (() => {
    try {
      const row = core.query<{ value: string }, []>("SELECT owners AS value FROM manifest WHERE singleton=1").get();
      if (!row) throw Error("Incomplete project");
      return row.value;
    } catch (error) {
      home[Symbol.dispose]();
      throw error;
    }
  })();
  const numbers = (() => {
    try {
      return allocations(root, authority);
    } catch (error) {
      home[Symbol.dispose]();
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
      home[Symbol.dispose]();
      throw err;
    }
  })();
  const { attachPreferences, settingsFor, ...services } = coreServices(home, projectId);
  const { work } = services;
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
  const service = (prepare?: Prepare) => ({
    recordId: address,
    watch: (receive: (change: typeof owner & { recordIds: string[] }) => void) =>
      db.commands.watch((recordIds) => {
        if (work.canRead(projectId)) receive({ ...owner, recordIds });
      }),
    ...db.legacy({
      check(scope) {
        check();
        forProject(scope);
      },
      validate(id, deleting) {
        if (deleting === undefined && isTicketProbe(id)) return;
        checkMetadata(id);
        if (deleting && db.page(1).groups.some((row) => statusAddress(row.group) === id))
          throw Error("Status is in use");
      },
      write: (run) => work.run(projectId, run),
    }),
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
      if (
        authority === "local" &&
        input.owner.workbenchId === projectId &&
        input.owner.extensionId === publishedOwner(projectId).extensionId
      )
        return unpublished(check);
      if (input.owner.extensionId !== extensionId || input.owner.workbenchId !== projectId)
        throw Error("Unknown owner");
      return {
        scopedRecords(type: string, id: string) {
          if (type !== "project" || id !== projectId) throw Error("Unsupported scope");
          return {
            outcome: async (id: string) => {
              check();
              return db.commands.outcome(id);
            },
            read: async (id: string) => {
              check();
              return db.read(id);
            },
            ...boardQueries(db, owner, check),
            commit: async () => {
              throw Error("Unsupported unconditional save");
            },
            commitIfCurrent: async (group: Parameters<typeof db.commands.commitIfCurrent>[0]) => {
              check();
              supportedMove(group);
              return work.run(projectId, () =>
                db.commands.commitIfCurrent(group, (request) => {
                  validateMove(db, request);
                  return prepare?.(request, db.value(request.edits[0]!.recordId));
                }),
              );
            },
          };
        },
      };
    },
  });
  const deps = {
    // Publication state is unknown in the relay trial.
    accountService: {
      readCachedManagedProjectPolicy: async (id: string) => {
        check();
        if (authority === "local" && id === projectId) return [];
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
    extensionStorageService: service(),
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
  attachPreferences(deps.extensionService);
  return {
    ...services,
    delivery: db.delivery,
    connect(id: string, extension: string, prepare?: Prepare) {
      if (id !== projectId || extension !== extensionId || !installed(id, extension)) throw Error("Unknown owner");
      const settings = (definitions: Parameters<typeof settingsFor>[0]["settings"]) =>
        settingsFor({
          extensionId,
          installedExtensionId: extensionId,
          extensionInstanceId: instance,
          settings: definitions,
        });
      const access = board(prepare ? { ...deps, extensionStorageService: service(prepare) } : deps, settings([]));
      return {
        ...access,
        settings,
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
            const revision = db.revision();
            if (!db.value(statusAddress(replace.statusId))) throw Error("Missing initial status");
            if (!(await db.appendAtRevision({ operationId: id, edits: [{ recordId, replace }] }, revision)))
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
      home[Symbol.dispose]();
    },
  };
}

export function board(deps: unknown, settings: { all(): Promise<unknown> } = { all: async () => ({}) }) {
  const storage = createStorageApi(deps as Parameters<typeof createStorageApi>[0], {
    extensionId,
    extensionInstanceId: instance,
    projectId,
  });
  const ctx = {
    storage,
    projectId,
    extensionId,
    settings,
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
