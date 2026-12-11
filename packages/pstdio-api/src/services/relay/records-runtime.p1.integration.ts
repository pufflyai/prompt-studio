import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { recordsExtensionApi } from "pstdio-api-contracts/extension-host";
import { createTransportFixture, startRelay } from "pstdio-relay/testing";
import { createLiveConnection } from "pstdio-sync/relay";
import { EventBus } from "../../features/sync/event-bus";
import { createCoreProjectInfo } from "../core-records/project-info";
import { managerAssetFixture } from "../record-storage/manager-assets.fixture";
import { readCloudProjectInfo } from "./cloud-project-info";
import { createNativeRelayAccess } from "./native-relay-access";
import { startRecordsProjectSync } from "./records-project-sync";
import { startRelayRuntime } from "./runtime";

setDefaultTimeout(60_000);
const fixture = createTransportFixture();
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());
const until = async (condition: () => boolean | Promise<boolean>, label: string) => {
  const deadline = Date.now() + 30_000;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error(`Timed out: ${label}`);
    await Bun.sleep(10);
  }
};

test("the Records runtime selects its provider without opening legacy storage owners", async () => {
  const context = await fixture.context();
  const manager = await managerAssetFixture(context, { projectId: context.scope.workbenchId, ownerId: "core" });
  let runtime: Awaited<ReturnType<typeof startRelayRuntime>> | undefined;
  try {
    const deps = new Proxy(
      { extensionApiMode: recordsExtensionApi, recordsService: manager.records },
      {
        get(target, property) {
          if (["extensionStorageService", "nativeDocuments", "personalHistoryService"].includes(String(property)))
            throw new Error(`Legacy capability selected: ${String(property)}`);
          return Reflect.get(target, property);
        },
      },
    );
    runtime = await startRelayRuntime({ deps: deps as never });
    expect(await runtime.status(context.scope.workbenchId)).toMatchObject({
      state: "first-download-incomplete",
      offlineReady: false,
    });
  } finally {
    await runtime?.close();
    await manager.close();
    await context.close();
  }
});

test("real project/private runtime streams and cloud recovery preserve the downloaded rename base", async () => {
  const context = await fixture.context({ accessLifetimeSeconds: 300 });
  const managerServer = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: context.managerHandler });
  const relay = startRelay({ hostname: "127.0.0.1", port: 0 }, context);
  const owner = { projectId: context.scope.workbenchId, ownerId: "core" };
  const a = await managerAssetFixture(context, owner);
  const b = await managerAssetFixture(context, owner);
  const sources: ReturnType<typeof startRecordsProjectSync>[] = [];
  const channels: ReturnType<typeof createLiveConnection>[] = [];
  const controllers: AbortController[] = [];
  const privateSpace = {
    type: "private" as const,
    userId: JSON.stringify([managerServer.url.origin, context.scope.accountId]),
  };
  const configuration = (manager: typeof a) => ({
    accountId: context.scope.accountId,
    workbenchId: owner.projectId,
    environmentId: manager.deviceId,
    relayOrigin: relay.url.origin,
    managerOrigin: managerServer.url.origin,
    renewalGrant: manager.deviceCredential,
  });
  const start = (manager: typeof a) => {
    const config = configuration(manager);
    const controller = new AbortController();
    controllers.push(controller);
    const access = createNativeRelayAccess({ ...config, signal: controller.signal });
    const live = createLiveConnection({
      origin: config.relayOrigin,
      projectId: config.workbenchId,
      access,
      signal: controller.signal,
      protocolVersion: 3,
    });
    channels.push(live);
    const deps = {
      extensionApiMode: recordsExtensionApi,
      recordsService: manager.records,
      projectInfoService: createCoreProjectInfo(manager.records),
      projectService: {
        get: async (id: string) => manager.local.projects.get(id),
        update: async (id: string, value: { name: string }) => manager.local.projects.update(id, value),
      },
      workspaceService: { getDefault: async () => null },
      extensionRuntimeCatalog: { invalidate() {} },
      eventBus: new EventBus(),
    };
    const source = startRecordsProjectSync({
      config,
      records: manager.records,
      deps: deps as never,
      access,
      live,
      signal: controller.signal,
      statusChanged() {},
    });
    sources.push(source);
    return source;
  };
  try {
    const projectInfo = createCoreProjectInfo(a.records);
    await projectInfo.write(owner.projectId, { name: "Remote project", composition: "remote-layout" });
    await a.records.forOwner({ ...owner, space: privateSpace }).commit({
      operationId: "personal",
      edits: [{ id: "private-marker", kind: "preference", replace: { owner: "private" } }],
    });
    const source = start(a);
    await until(
      () => source.spaceStatuses().every((status) => status.downloaded && !status.pending),
      "source project/private Records",
    );
    const discovery = await readCloudProjectInfo(configuration(b), new AbortController().signal, recordsExtensionApi);
    expect(discovery.info).toMatchObject({ name: "Remote project", composition: "remote-layout" });
    if (discovery.storage !== "records") throw new Error("Records discovery expected");
    await discovery.initialize(b.records, new AbortController().signal);
    expect((await createCoreProjectInfo(b.records).read(owner.projectId)).name).toBe("Remote project");
    await createCoreProjectInfo(b.records).write(owner.projectId, { name: "Renamed before runtime" });
    const receiver = start(b);
    await until(
      async () =>
        receiver.spaceStatuses().every((status) => status.downloaded && !status.pending) &&
        (await projectInfo.read(owner.projectId)).name === "Renamed before runtime",
      "rename on preserved canonical base",
    );
    expect((await b.records.forOwner({ ...owner, space: privateSpace }).get("private-marker"))?.value).toEqual({
      owner: "private",
    });
    await until(
      () => a.local.projects.get(owner.projectId)?.name === "Renamed before runtime",
      "project metadata projection",
    );
    await receiver.restart();
    await until(
      () => receiver.spaceStatuses().every((status) => status.downloaded && !status.needsAttention),
      "restarted project/private Records",
    );
    expect((await createCoreProjectInfo(b.records).read(owner.projectId)).name).toBe("Renamed before runtime");
  } finally {
    for (const controller of controllers) controller.abort();
    for (const source of sources) source.close();
    await Promise.allSettled(sources.map((source) => source.done));
    for (const channel of channels) channel.close();
    await Promise.allSettled(channels.map((channel) => channel.done));
    await Promise.all([a.close(), b.close()]);
    await relay.stop(true);
    await managerServer.stop(true);
    await context.close();
  }
});
