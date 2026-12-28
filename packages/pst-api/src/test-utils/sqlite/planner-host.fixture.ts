/// <reference lib="es2023.array" />
// Planner targets ES2023 and uses findLast in its migration reader.
// One generated current-schema project. Only the project shell is immutable.
// This harness calls the host's storage boundary and the extension's real page
// reader in process. Project routes run without a listener, renderer or worker.

import { existsSync, lstatSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readTicketViewPage, ticketViewIndex } from "planner/testing/records";
import { openCore, openRecordStore, openReservations, projectExtensionId } from "pst-db/test-fixtures";
import { createAssetBytesStorage } from "pst-storage";
import { type GroupCommit, storageRecordId, typedFieldValue } from "pst-sync/records";
import type { Json, StorageRecordIndex } from "pst-sync-contracts";
import { createResourcesApi } from "../../features/extensions/command-environment/resources";
import { createStorageApi } from "../../features/extensions/command-environment/storage";
import { publishedOwner } from "../../features/extensions/publication/catalog";
import { createExtensionSourceReaders } from "../../services/extension-service-support";
import { localFiles } from "../../services/local-files";
import { coreServices } from "./core-services.fixture";
import {
  checkMetadata,
  seedMetadata,
  statusAddress,
  summary,
  ticketMarker,
  unpublished,
  validateMetadata,
} from "./metadata.fixture";
import { isTicketProbe, supportedMove, validateFileEdit, validateMove } from "./moves.fixture";
import { boardQueries } from "./queries.fixture";

const projectId = "p",
  extensionId = "pstdio.planner";
const owner = { workbenchId: projectId, extensionId };
const plannerSource = resolve(dirname(fileURLToPath(import.meta.resolve("planner/testing/records"))), "..");
// A cached catalog can outlive a removed checkout. Require its original
// local manifest and entry file before starting another worker command.
export function plannerPackagePresent(path: string) {
  return !!(
    lstatSync(path, { throwIfNoEntry: false })?.isDirectory() &&
    lstatSync(join(path, "package.json"), { throwIfNoEntry: false })?.isFile() &&
    lstatSync(join(path, "extension.ts"), { throwIfNoEntry: false })?.isFile()
  );
}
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
      (fields.parentId != null && typeof fields.parentId !== "string") ||
      typeof fields.createdInstant !== "number" ||
      typeof fields.createdAt !== "string" ||
      fields.createdAt.length === 10 ||
      (fields.blockedReason != null && typeof fields.blockedReason !== "string") ||
      typeof position !== "string" ||
      typeof statusId !== "string"
    )
      throw Error("Unsupported fixture ticket");
    const saved = identity(id);
    if (!saved) throw Error("Unknown ticket number");
    fields.shorthand = saved.shorthand;
    return { position, group: statusId, fields };
  };
}
const fileBytes = (root: string) => createAssetBytesStorage(join(root, "storage"));
function records(root: string, numbers: ReturnType<typeof allocations>, authority: Authority) {
  const bytes = fileBytes(root);
  return openRecordStore({
    authority,
    scope: { ...owner, accountId: "account" },
    path: join(root, "records.sqlite"),
    layout: "cards/3",
    project: projectCard(numbers.identity),
    verifyComplete: async (assets) => {
      if (authority !== "local") throw Error("No file service");
      for (const asset of assets) await bytes.verify(owner, asset);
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
  core.exec(` CREATE TABLE manifest(singleton INTEGER PRIMARY KEY CHECK(singleton=1),owners TEXT NOT NULL,
 project_id TEXT NOT NULL, extension_ref TEXT NOT NULL,
 FOREIGN KEY(project_id,extension_ref) REFERENCES installed(project_id,extension_ref) ON DELETE RESTRICT);
 CREATE TABLE migrations(type TEXT,id TEXT,version INTEGER,PRIMARY KEY(type,id)) WITHOUT ROWID`);
  core.transaction(() => {
    core.run("INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES(?,?,?,?,?)", [
      projectId,
      "Generated",
      "P",
      date,
      date,
    ]);
    core.run("INSERT INTO migrations VALUES('project',?,5),('migration','timeline.placements',1)", [projectId]);
  })();
  const source = await home.installedExtensionSourcesDBService.register({
    extension_id: extensionId,
    install_name: extensionId,
    display_name: "Planner",
    source_kind: "local_path",
    source_path: plannerSource,
    status: "loaded",
  });
  const { id: instance } = await home.extensionInstancesDBService.create({
    scope_id: projectId,
    scope_type: "project",
    installed_extension_id: source.id,
  });
  using numbers = allocations(root, authority);
  using db = records(root, numbers, authority);
  if (count === undefined) return;
  await seedMetadata(db, instance, seed?.tags);
  if (authority === "local")
    await db.commit({
      operationId: "ticket-migration",
      edits: [{ recordId: ticketMarker, replace: { keyPrefix: "ticket:" } }],
    });
  for (let i = 0; i < count; i += 50) {
    await numbers.reserve(Array.from({ length: Math.min(count - i, 50) }, (_, j) => `row-${i + j}`));
    await db.commit({
      operationId: `seed${i}`,
      edits: Array.from({ length: Math.min(count - i, 50) }, (_, j) => (seed?.ticket ?? ticket)(i + j)),
    });
  }
  core.run("INSERT INTO manifest VALUES(1,?,?,?)", [
    JSON.stringify([numbers.incarnation, db.incarnation]),
    projectId,
    source.id,
  ]);
}
type Scope = { scope_type: string; scope_id: string; extension_instance_id: string };
function forProject(scope: Scope, instance: string) {
  if (scope.extension_instance_id !== instance || scope.scope_type !== "project" || scope.scope_id !== projectId)
    throw Error("Unknown owner");
}

function manifestOf(home: ReturnType<typeof openCore>) {
  try {
    const row = home.db
      .query<{ value: string; extension_ref: string }, [string]>(
        "SELECT owners AS value,extension_ref FROM manifest WHERE singleton=1 AND project_id=?",
      )
      .get(projectId);
    if (!row) throw Error("Incomplete project");
    return row;
  } catch (error) {
    home[Symbol.dispose]();
    throw error;
  }
}

type Prepare = (group: GroupCommit, before: Json | undefined) => Promise<string | undefined>;

function openStores(root: string, authority: Authority) {
  if (!existsSync(join(root, "records.sqlite"))) throw Error("Missing records");
  if (!existsSync(numbersPath(root))) throw Error("Missing numbers");
  if (!plannerPackagePresent(plannerSource)) throw Error("Planner source unavailable");
  const home = openCore(root, "existing");
  const core = home.db;
  const manifest = manifestOf(home);
  const sourceId = home.enabledLocalSource(projectId, extensionId, plannerSource);
  if (!sourceId || sourceId !== manifest.extension_ref) {
    home[Symbol.dispose]();
    throw Error("Planner source unavailable");
  }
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
      if (manifest.value !== JSON.stringify([numbers.incarnation, owner.incarnation])) {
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
  return { home, core, db, numbers, sourceId };
}
function localProvider(
  home: ReturnType<typeof openCore>,
  projects: ReturnType<typeof coreServices>["projects"],
  sourceId: string,
  instance: string,
) {
  const { work } = projects;
  const installed = (id: string, extension: string) =>
    id === projectId &&
    extension === extensionId &&
    work.canRead(id) &&
    home.enabledLocalSource(id, extension, plannerSource) === sourceId;
  const check = () => {
    if (!installed(projectId, extensionId)) throw Error("Unavailable owner");
  };
  const checkCommand = () => {
    check();
    if (!plannerPackagePresent(plannerSource)) throw Error("Planner source unavailable");
  };
  const readers = createExtensionSourceReaders({
    projectService: projects,
    extensionInstancesService: home.extensionInstancesDBService,
    installedExtensionSourcesService: home.installedExtensionSourcesDBService,
  });
  const listEnabledSourcesForProject = async (id: string) => {
    if (id !== projectId) throw Error("Unknown project");
    check();
    const rows = await readers.listEnabledSourcesForProject(id);
    const row = rows[0];
    checkCommand();
    if (
      rows.length !== 1 ||
      !row ||
      row.instance.id !== instance ||
      row.installedSource.extension_id !== extensionId ||
      row.installedSource.source_path !== plannerSource ||
      row.installedSource.source_kind !== "local_path" ||
      row.installedSource.status !== "loaded"
    )
      throw Error("Unexpected extension source");
    return rows;
  };
  return {
    installed,
    check,
    checkCommand,
    extensionService: {
      getProjectExtensionInstance: async (id: string, key: string) =>
        key === instance && installed(id, extensionId) ? readers.getProjectExtensionInstance(id, key) : null,
      listEnabledSourcesForProject,
    },
  };
}
export function openProject(root: string, authority: Authority = "relay") {
  const { home, core, db, numbers, sourceId } = openStores(root, authority);
  const instance = projectExtensionId(projectId, sourceId);
  const { attachPreferences, settingsFor, ...services } = coreServices(home, projectId);
  const { work } = services;
  const { installed, check, checkCommand, extensionService } = localProvider(
    home,
    services.projects,
    sourceId,
    instance,
  );
  const files = localFiles({
    owner,
    instance,
    bytes: fileBytes(root),
    db,
    work,
    installed: () => authority === "local" && installed(projectId, extensionId),
  });
  const service = (prepare?: Prepare, editor?: ReturnType<typeof files.edit>) => ({
    recordId: address,
    watch: (receive: (change: typeof owner & { recordIds: string[] }) => void) =>
      db.commands.watch((recordIds) => {
        if (work.canRead(projectId)) receive({ ...owner, recordIds });
      }),
    ...db.legacy({
      check(scope) {
        check();
        forProject(scope, instance);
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
        scopedRecords(type: string, id: string, initial?: StorageRecordIndex[]) {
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
            async readMany(ids: string[]) {
              if (ids.length > 100) throw Error("A batch can read at most 100 records");
              check();
              const at = db.revision();
              const rows = await Promise.all(ids.map(db.read));
              if (db.revision() !== at) throw Error("Stale batch");
              return rows;
            },
            ...boardQueries(db, owner, check, numbers.resolve, initial),
            commit: async () => {
              throw Error("Unsupported unconditional save");
            },
            commitIfCurrent: async (group: Parameters<typeof db.commands.commitIfCurrent>[0]) => {
              check();
              if (editor) return editor.commit(group);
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
      identityMany: async (input: { projectId: string; extensionId: string; kind: string; ids: string[] }) => {
        check();
        if (
          input.projectId !== projectId ||
          input.extensionId !== extensionId ||
          input.kind !== "ticket" ||
          input.ids.length > 100
        )
          throw Error("Unsupported identity request");
        return input.ids.map(numbers.identity);
      },
      identity: async ({ id }: { id: string }) => {
        check();
        return numbers.identity(id);
      },
    },
    extensionStorageService: service(),
    extensionFileService: files.files,
    extensionService,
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
    dependencies: deps,
    checkCommand,
    instance,
    boardViewsService: home.boardViewsDBService,
    delivery: db.delivery,
    revision: db.revision,
    editFile(id: string, signal: AbortSignal) {
      const editor = files.edit(namespace(`ticket:${id}`), signal, (parent, file) =>
        validateFileEdit(db, id, parent, file),
      );
      return {
        extensionFileService: editor.files,
        extensionStorageService: service(undefined, editor),
        finish: editor.finish,
      };
    },
    connect(id: string, extension: string, prepare?: Prepare) {
      if (id !== projectId || extension !== extensionId || !installed(id, extension)) throw Error("Unknown owner");
      const settings = (definitions: Parameters<typeof settingsFor>[0]["settings"]) =>
        settingsFor(
          {
            extensionId,
            installedExtensionId: sourceId,
            extensionInstanceId: instance,
            settings: definitions,
          },
          check,
        );
      const extensionStorageService = prepare ? service(prepare) : deps.extensionStorageService;
      const access = board({ ...deps, extensionStorageService }, instance, settings([]));
      return {
        ...access,
        extensionStorageService,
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

export function board(
  deps: unknown,
  instance: string,
  settings: { all(): Promise<unknown> } = { all: async () => ({}) },
) {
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
