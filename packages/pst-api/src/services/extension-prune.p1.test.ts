import { describe, expect } from "bun:test";
import { createExtensionStorageDBService } from "pst-db";
import { pruneProjectExtensionInstances } from "./extension-prune";
import { type LocalServices, testLocalServices } from "./local-services.test-fixture";

const EXTENSIONS_ROOT = "/ext-root";
const MISSING_SOURCE_PATH = `${EXTENSIONS_ROOT}/planner`;

const missingTool = async (store: LocalServices) => {
  const { sources, instances, extensionUserDataService } = store;
  const { id: projectId } = await store.projects.create({ name: "Planner" });
  const deps = {
    extensionInstancesService: instances,
    installedExtensionSourcesService: sources,
    extensionUserDataService,
    notifyInstalledSourcesChanged: async () => {},
  };
  const installed = await sources.register({
    install_name: "planner",
    extension_id: "pstdio.planner",
    display_name: "Planner",
    source_kind: "local_path",
    source_path: MISSING_SOURCE_PATH,
  });
  const instance = await instances.create({
    installed_extension_id: installed.id,
    scope_type: "project",
    scope_id: projectId,
  });
  return {
    projectId,
    instanceId: instance.id,
    instances,
    prune: () =>
      pruneProjectExtensionInstances(deps, { activeSourcePaths: [], projectId, sourcePathPrefix: EXTENSIONS_ROOT }),
  };
};

const saveTicket = async (store: LocalServices, projectId: string, instanceId: string) => {
  if ("db" in store) {
    const storage = createExtensionStorageDBService(store.db);
    await storage.setCollectionItem({
      extension_instance_id: instanceId,
      scope_type: "project",
      scope_id: projectId,
      collection: "tickets",
      item_id: "T-1",
      value_json: { title: "Keep me" },
      project_id: projectId,
    });

    return async () => {
      const tickets = await storage.listCollection({
        extension_instance_id: instanceId,
        scope_type: "project",
        scope_id: projectId,
        collection: "tickets",
      });
      expect(tickets).toHaveLength(1);
    };
  }
  const owner = { projectId, ownerId: "pstdio.planner" };
  const service = store.state.manager.records;
  await service.registerKinds({ ...owner, kinds: { ticket: {} } });
  const records = service.forOwner(owner);
  await records.commit({
    operationId: "save-ticket",
    edits: [{ kind: "ticket", id: "T-1", replace: { title: "Keep me" } }],
  });
  return async () => {
    expect((await records.get("T-1"))?.value).toEqual({ title: "Keep me" });
  };
};

describe("pruneProjectExtensionInstances", () => {
  testLocalServices("keeps an instance whose source vanished when it still owns user data", async (store) => {
    const { projectId, instanceId, instances, prune } = await missingTool(store);
    const check = await saveTicket(store, projectId, instanceId);
    expect(await prune()).toHaveLength(0);
    expect(await instances.get(instanceId)).not.toBeNull();
    await check();
  });
  testLocalServices("still prunes an instance whose source vanished when it owns no user data", async (store) => {
    const { instanceId, instances, prune } = await missingTool(store);
    expect(await prune()).toHaveLength(1);
    expect(await instances.get(instanceId)).toBeNull();
  });
});
