import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { recordsExtensionApi } from "pstdio-api-contracts/extension-host";
import {
  createExtensionInstancesDBService,
  createInstalledExtensionSourcesDBService,
  createSqliteProjectsAppService,
  createSqliteWorkspacesAppService,
} from "pstdio-db/sqlite";
import { stopExtensionPreparation } from "pstdio-extensions";
import { createProjectExtensionRuntimeCatalog } from "../../features/extensions/project-extension-runtime-catalog";
import { createSqliteRecordsFixture } from "../../test-utils/sqlite-records.fixture";
import { createRecordsSkillService } from "./catalog";

export const skillCatalogFixture = async (input: { onChanged?(): void | Promise<void> } = {}) => {
  const state = createSqliteRecordsFixture();
  const oldHome = process.env.PSTDIO_HOME;
  process.env.PSTDIO_HOME = state.home;
  let sources = createInstalledExtensionSourcesDBService(state.connection.db);
  let instances = createExtensionInstancesDBService(state.connection.db);
  let projects = createSqliteProjectsAppService(state.connection.db);
  let workspaces = createSqliteWorkspacesAppService(state.connection.db, state.core.links, {
    onCleanupError: (error) => {
      throw error;
    },
    onRepaired: () => {},
  });
  const readSource = async (projectId: string, instanceId: string) => {
    const instance = await instances.get(instanceId);
    if (!instance || instance.scope_id !== projectId) return null;
    const installedSource = await sources.get(instance.installed_extension_id);
    return installedSource ? { instance, installedSource } : null;
  };
  const catalog = createProjectExtensionRuntimeCatalog({
    extensionApiMode: recordsExtensionApi,
    extensionService: {
      listEnabledSourcesForProject: async (projectId) => {
        const rows = await Promise.all(
          (await instances.list({ scope_id: projectId }))
            .filter((row) => row.enabled)
            .map((row) => readSource(projectId, row.id)),
        );
        return rows.filter((row) => row !== null);
      },
    },
    projectService: { get: async (id) => projects.get(id) },
    workspaceService: { getDefault: async (id) => workspaces.getDefault(id), list: async (id) => workspaces.list(id) },
  });
  let changes = 0;
  const createService = () =>
    createRecordsSkillService({
      records: state.records,
      preferences: state.core.preferences,
      catalog,
      readSource,
      onChanged: async () => {
        changes++;
        await input.onChanged?.();
      },
    });
  let service = createService();
  const install = async (name = "skills", order = ["records", "static"], ownerName = name, staticId = "static") => {
    const sourcePath = join(state.home, "extensions", name);
    await mkdir(join(sourcePath, "static"), { recursive: true });
    await writeFile(join(sourcePath, "static", "SKILL.md"), "# Static\n");
    await writeFile(
      join(sourcePath, "package.json"),
      JSON.stringify({
        name: ownerName,
        publisher: "example",
        version: "1.0.0",
        main: "extension.ts",
        engines: { pstdio: "^0.7.0" },
      }),
    );
    const declarations = {
      records: '{id:"declared",ref:{kind:"skill",id:"declared"},from:{records:{kind:"skill"}}}',
      static: `{id:${JSON.stringify(staticId)},ref:{kind:"skill",id:${JSON.stringify(staticId)}},title:"Static",source:{kind:"package-asset",path:"./static",baseUrl:import.meta.url}}`,
    };
    await writeFile(
      join(sourcePath, "extension.ts"),
      `export default {storage:{kinds:{skill:{indexes:[{equality:["name"]}]},hidden:{indexes:[{equality:["name"]}]}}},skills:[${order.map((key) => declarations[key as keyof typeof declarations]).join(",")}]};`,
    );
    const source = await sources.register({
      install_name: name,
      extension_id: `example.${ownerName}`,
      display_name: name,
      source_kind: "local_path",
      source_path: sourcePath,
      source_ref: null,
      manifest_json: {},
      version: "1.0.0",
      source_hash: null,
      loaded_revision: null,
      last_loaded_at: null,
      last_error_json: null,
    });
    const instance = await instances.create({
      scope_type: "project",
      scope_id: "p",
      installed_extension_id: source.id,
      enabled: true,
    });
    catalog.invalidate({ projectId: "p", reason: "enablement_changed" });
    await catalog.get("p");
    const snapshot = catalog.readPublishedSnapshot("p")!;
    if (snapshot.runtime.diagnostics.some((row) => row.severity === "error"))
      throw new Error(JSON.stringify(snapshot.runtime.diagnostics));
    await state.records.registerKinds({
      projectId: "p",
      ownerId: source.extension_id,
      kinds: { skill: { indexes: [{ equality: ["name"] }] }, hidden: { indexes: [{ equality: ["name"] }] } },
    });
    return {
      source,
      instance,
      sourcePath,
      snapshot,
      records: state.records.forOwner({ projectId: "p", ownerId: source.extension_id }),
    };
  };
  return {
    state,
    catalog,
    readSource,
    install,
    get service() {
      return service;
    },
    get sources() {
      return sources;
    },
    get instances() {
      return instances;
    },
    get workspaces() {
      return workspaces;
    },
    async restart() {
      await service.close();
      await state.restart();
      sources = createInstalledExtensionSourcesDBService(state.connection.db);
      instances = createExtensionInstancesDBService(state.connection.db);
      projects = createSqliteProjectsAppService(state.connection.db);
      workspaces = createSqliteWorkspacesAppService(state.connection.db, state.core.links, {
        onCleanupError: (error) => {
          throw error;
        },
        onRepaired: () => {},
      });
      catalog.invalidate({ projectId: "p", reason: "runtime_refresh" });
      service = createService();
    },
    get changes() {
      return changes;
    },
    async close() {
      try {
        await service.close();
        await stopExtensionPreparation();
      } finally {
        if (oldHome === undefined) delete process.env.PSTDIO_HOME;
        else process.env.PSTDIO_HOME = oldHome;
        await state.close();
      }
    },
  };
};
