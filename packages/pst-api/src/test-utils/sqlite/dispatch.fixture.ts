import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { KanbanRendererQueryParams, KanbanRendererQueryResult } from "pst-api-contracts/extension-kernel";
import { projectExtensionId } from "pst-db/test-fixtures";
import type { StorageRecordIndex } from "pst-sync-contracts";
import { activityStorageOwner } from "../../features/activity/resource-activity-store";
import type { ExtensionsRouteDeps } from "../../features/extensions/deps";
import { executeProjectExtensionCommand } from "../../features/extensions/execute-project-extension-command";
import type { ExtensionStorageIndexService } from "../../features/extensions/extension-storage-indexes";
import { createProjectExtensionRuntimeCatalog } from "../../features/extensions/project-extension-runtime-catalog";
import { createBoardViewsRoutes } from "../../features/views/routes";
import { createTestExtensionProcessOwners } from "../create-test-extension-process-owners";
import { validateActivity } from "./activity.fixture";
import { openCommandOwner } from "./command-host.fixture";

const projectId = "p",
  extensionId = "pstdio.planner";
type Owner = Awaited<ReturnType<typeof openCommandOwner>>;

// Register logical definitions at catalog admission. The generated owner
// rejects unsupported requests when they reach the actual query reader.
function bindings({ host, entries }: Owner) {
  let definitions: StorageRecordIndex[] | undefined;
  const installIndexes: ExtensionStorageIndexService["installIndexes"] = async (owners, validate) => {
    let next = definitions;
    for (const input of owners) {
      if (input.owner.extensionId === extensionId && input.owner.workbenchId === projectId && !input.hostManaged) {
        next = structuredClone(input.definitions);
      } else validateActivity(input);
    }
    validate?.();
    definitions = next;
  };
  const storage = (
    base: Owner["access"]["extensionStorageService"],
    writer?: ReturnType<Owner["delivery"]["writer"]>,
  ) => ({
    ...base,
    installIndexes,
    async open(input: Parameters<typeof entries.open>[0]) {
      if (input.owner.extensionId === activityStorageOwner(projectId).extensionId) return entries.open(input);
      const store = await base.open(input as Parameters<typeof base.open>[0]);
      if (!("scopedRecords" in store)) return store;
      return {
        scopedRecords(type: string, id: string) {
          if (!definitions) throw Error("Missing Planner definitions");
          const records = store.scopedRecords(type, id, definitions);
          const query = async (q: Parameters<typeof records.query>[0]) => writer?.statusPage(q) ?? records.query(q);
          return { ...records, query };
        },
      };
    },
  });
  return {
    storage,
    count: () => definitions?.length ?? 0,
    service: storage(host.dependencies.extensionStorageService),
  };
}

// Only the workspace source with fixed board, ticket, file and status operations. No entrypoint
// for arbitrary packages, commands, workspaces, listeners or real homes.
export async function openDispatch(root: string) {
  const source = resolve(dirname(fileURLToPath(import.meta.resolve("planner/testing/records"))), "..");
  const owner = await openCommandOwner(root);
  const { host, entries, delivery, access } = owner;
  const extensionService = host.dependencies.extensionService;
  const instance = projectExtensionId(projectId, extensionId);
  const enabled = {
    instance: { id: instance },
    installedSource: {
      id: extensionId,
      extension_id: extensionId,
      source_kind: "local_path",
      source_path: source,
      status: "loaded",
    },
  };
  const listEnabledSourcesForProject = async (id: string) => {
    if (!(await extensionService.getProjectExtensionInstance(id, instance))) throw Error("Unknown project");
    return [enabled];
  };
  const processes = createTestExtensionProcessOwners(listEnabledSourcesForProject);
  let release: (() => void) | undefined;
  const close = async () => {
    release?.();
    try {
      await processes.dispose();
    } finally {
      owner[Symbol.dispose]();
    }
  };
  try {
    const registration = bindings(owner);
    const services = {
      ...host.dependencies,
      extensionService: { ...extensionService, listEnabledSourcesForProject },
      extensionStorageService: registration.service,
      extensionSettingsService: host.extensionSettingsService,
      projectService: host.projects,
      eventBus: host.eventBus,
      workspaceService: { getDefault: async () => null, list: async () => [] },
      extensionProcessOwners: processes,
    };
    const catalog = createProjectExtensionRuntimeCatalog(
      services as unknown as Parameters<typeof createProjectExtensionRuntimeCatalog>[0],
    );
    release = () => catalog.invalidate({ projectId, reason: "project_deleted" });
    const start = async () => {
      const { runtime } = await catalog.get(projectId);
      if (!runtime.commands.some((c) => c.id === "pstdio.planner.command.update-ticket"))
        throw Error("Planner unavailable");
      return { commands: runtime.commands.length, definitions: registration.count() };
    };
    const runtime = { ...services, extensionRuntimeCatalog: catalog } as unknown as ExtensionsRouteDeps;
    const views = viewRequests(host, runtime);
    const move = async (id: string, status: string) =>
      host.work.run(projectId, async () => {
        if (!host.work.canRead(projectId)) throw Error("Unavailable project");
        await delivery.recover();
        const writer = delivery.writer(id, access);
        const deps = {
          ...services,
          extensionRuntimeCatalog: catalog,
          extensionStorageService: registration.storage(writer.extensionStorageService, writer),
        };
        const result = await executeProjectExtensionCommand(deps as unknown as ExtensionsRouteDeps, {
          projectId,
          commandId: "pstdio.planner.command.update-ticket",
          body: { source: "api", params: { id, status } },
        });
        if (!result.outcome.ok) throw Error(result.outcome.reason);
        // The host published through the normal Activity API. Match its receipt
        // by replay key before retiring the original durable request.
        await delivery.recover();
        return { ticket: result.outcome.value, eventIds: result.eventIds };
      });
    const resource = (id: string, documentId?: string) => ({
      type: "ticket",
      id,
      projectId,
      extensionId,
      ...(documentId ? { metadata: { documentId } } : {}),
    });
    const version = (id: string, documentId?: string) => JSON.stringify([id, documentId, host.revision()]);
    const writeFile = (
      id: string,
      params: { content: string; documentId: string; version: string } | { name: string },
    ) =>
      host.work.run(projectId, async (signal) => {
        const editor = host.editFile(id, signal);
        if ("documentId" in params && params.version !== version(id, params.documentId))
          throw Error("Document changed. Reload before saving.");
        const create = "name" in params;
        const deps = {
          ...services,
          extensionRuntimeCatalog: catalog,
          extensionFileService: editor.extensionFileService,
          extensionStorageService: registration.storage(editor.extensionStorageService),
        };
        const result = await executeProjectExtensionCommand(deps as unknown as ExtensionsRouteDeps, {
          projectId,
          commandId: create
            ? "pstdio.planner.command.create-ticket-file"
            : "pstdio.planner.command.save-ticket-content",
          body: {
            source: "dashboard",
            params: create ? { ticketId: id, name: params.name } : { content: params.content },
            resource: resource(id, create ? undefined : params.documentId),
          },
        });
        if (!result.outcome.ok) throw Error(result.outcome.reason);
        editor.finish();
        return result.outcome.value;
      });
    const read = async (
      commandId: string,
      params: Record<string, unknown>,
      source: "api" | "dashboard",
      selection?: ReturnType<typeof resource>,
    ) => {
      const result = await executeProjectExtensionCommand(runtime, {
        projectId,
        commandId,
        body: { source, params, resource: selection },
      });
      if (!result.outcome.ok) throw Error(result.outcome.reason);
      return result.outcome.value;
    };
    return {
      query: async (params: Omit<KanbanRendererQueryParams, "renderer">) =>
        (await read(
          "pstdio.planner.view.tickets.kanban.query",
          params,
          "dashboard",
        )) as unknown as KanbanRendererQueryResult,
      createFile: async (id: string, name: string) => {
        const value = await writeFile(id, { name });
        if (!value || typeof value !== "object" || !("id" in value) || typeof value.id !== "string")
          throw Error("Expected created file");
        return { id: value.id };
      },
      saveFile: (id: string, documentId: string, content: string, version: string) =>
        writeFile(id, { documentId, content, version }),
      content: async (id: string, documentId?: string) => {
        const at = version(id, documentId);
        const value = await read(
          "pstdio.planner.command.get-ticket-content",
          {},
          "dashboard",
          resource(id, documentId),
        );
        if (at !== version(id, documentId)) throw Error("Document changed while reading");
        if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("Expected ticket content");
        return { ...value, version: at };
      },
      get: (id: string) => read("pstdio.planner.command.get-ticket", { id }, "api"),
      start,
      views,
      move,
      page: access.page,
      storage: access.storage,
      work: host.work,
      eventBus: host.eventBus,
      async change(id: string, key: string) {
        if (!host.work.canRead(projectId)) throw Error("Unavailable project");
        return entries.get({ projectId, extensionId, type: "ticket", id }, key);
      },
      [Symbol.asyncDispose]: close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}

// Resolving fields can call a worker. Recheck removal at the synchronous
// SQLite write, including the implicit initialization and cleanup on GET.
function viewRequests(host: Owner["host"], runtime: ExtensionsRouteDeps) {
  const db = host.boardViewsService;
  const check = () => {
    host.work.assertAvailable(projectId);
    if (!host.work.canRead(projectId)) throw Error("Unavailable project");
  };
  const write =
    <A extends unknown[], T>(call: (...args: A) => Promise<T>) =>
    async (...args: A) => {
      check();
      return call(...args);
    };
  const routes = createBoardViewsRoutes({
    ...runtime,
    boardViewsService: {
      ...db,
      initialize: write(db.initialize),
      clean: write(db.clean),
      create: write(db.create),
      update: write(db.update),
      setDefault: write(db.setDefault),
      reorder: write(db.reorder),
      remove: write(db.remove),
      removeOrphaned: write(db.removeOrphaned),
    },
  });
  return (path: string, method = "GET", body?: unknown) =>
    host.work.run(projectId, async () => {
      check();
      const response = await routes.request(`/projects/${projectId}/${path}`, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      check();
      return response;
    });
}
