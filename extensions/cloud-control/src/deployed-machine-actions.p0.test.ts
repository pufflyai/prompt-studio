import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { accountEvents, type ExtensionConnectionsApi, type NavigationTarget } from "@pstdio/sdk/extensions";
import { makeCommandContext } from "@pstdio/sdk/testing";
import { preference, savePreference } from "./cloud-records";
import { deployedName, deployedStatus, workspaceAccess, workspaceSignIn } from "./deployed-controller";
import { acknowledgeDeployedLaunch, deployedTemplateChoices, launchDeployedWorkspace } from "./deployed-launch";
import {
  deployedWorkspaceLogsView,
  openDeployedMachine,
  stopDeployedWorkspace,
  stopDeployedWorkspaceWorker,
} from "./deployed-machine";
import { canOpenDeployedPreview, projectDeployedMachineResource } from "./deployed-machine-resource";
import { listDeployedMachines } from "./deployed-machines-commands";
import { openDeployedPreview } from "./deployed-preview";
import { deployedSelectionWorker, dismissedDeployedMachineKey } from "./deployed-selection";
import { deployedMachineId, selectedWorkspaceSignIn } from "./lab-navigation";
import type { ControllerMachine } from "./machines";
import { createRunStorage } from "./testing/run-storage-fixture";

function fixture(state: ControllerMachine["state"], preview: boolean) {
  const machine: ControllerMachine = {
    id: randomUUID(),
    external_id: "deployed-example",
    state,
    agent_state: "connected",
    change_cursor: 1,
    reason_code: null,
    failure: null,
    created_at: "2026-11-22T00:00:00Z",
    template: { name: preview ? "prompt-studio-preview" : "tests", version: "1", digest: "fixture" },
    metadata: { purpose: preview ? "pstdio-preview" : "remote-testing" },
    persistence: {
      enabled: false,
      conversation_resume: { status: "unknown", reason: null },
      latest_checkpoint_id: null,
    },
  };
  const opened: NavigationTarget[] = [];
  const requests: { connection: string; path: string }[] = [];
  const invitation = {
    workspaceId: machine.id,
    url: "https://preview.example.test/#invite",
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  };
  const ctx = makeCommandContext({
    storage: createRunStorage(),
    projectId: "project",
    params: {},
    overrides: {
      extensionId: "pstdio.cloud-control",
      navigation: { open: (target) => opened.push(target) },
      connections: {
        request: async <TBody>(
          connection: Parameters<ExtensionConnectionsApi["request"]>[0],
          request: Parameters<ExtensionConnectionsApi["request"]>[1],
        ) => {
          requests.push({ connection, path: request.path });
          const workspace = request.path.includes("?") ? { items: [machine], next_cursor: null } : machine;
          const body = workspace;
          return { status: 200, headers: {}, body: body as TBody };
        },
      },
    },
  });
  Reflect.deleteProperty(ctx.account, "workspaceSession");
  const row = async () => {
    const result = await listDeployedMachines.run(ctx, {});
    return result.rows[0]?.resource;
  };
  const open = async () => {
    await openDeployedMachine.run(ctx, { machineId: machine.id });
    const target = opened.at(-1);
    if (target?.kind !== "page" || !target.resource) throw new Error("Expected deployed machine navigation");
    expect(target.resource).toMatchObject({
      id: machine.id,
      label: machine.external_id,
      extensionId: ctx.extensionId,
      projectId: ctx.projectId,
    });
    expect(target.parent).toMatchObject({
      page: { id: "deployed", extensionId: ctx.extensionId },
      resource: { type: "deployed-instance", label: "Deployed PocketCoder" },
    });
    return target.resource;
  };
  return { ctx, machine, row, open, opened, requests, invitation };
}

test.each([
  { state: "queued", preview: false, stop: true, openPreview: false },
  { state: "ready", preview: false, stop: true, openPreview: false },
  { state: "ready", preview: true, stop: true, openPreview: true },
  { state: "terminating", preview: true, stop: false, openPreview: false },
  { state: "canceled", preview: true, stop: false, openPreview: false },
] as const)("opening a deployed machine retains its row actions (%j)", async (input) => {
  const f = fixture(input.state, input.preview);
  for (const resource of [await f.row(), await f.open()]) {
    expect(resource?.metadata?.canStop === true).toBe(input.stop);
    expect(resource?.metadata?.canOpenPreview === true).toBe(input.openPreview);
  }
});

test("opening a machine uses its current state instead of stale table availability", async () => {
  const f = fixture("ready", true);
  expect((await f.row())?.metadata).toMatchObject({ canStop: true, canOpenPreview: true });
  f.machine.state = "terminating";
  const resource = await f.open();
  expect(resource.metadata?.canStop === true).toBe(false);
  expect(resource.metadata?.canOpenPreview === true).toBe(false);
});

test("the machine list leaves out workspaces removed from Cloud Workspaces", async () => {
  const f = fixture("canceled", false);
  expect(await f.row()).toBeDefined();
  await savePreference(f.ctx.storage, dismissedDeployedMachineKey(f.machine.id), true);
  expect(await f.row()).toBeUndefined();
});

test("the signed-out host keeps the selected Cloud deployment and retained legacy links stay explicit", async () => {
  const f = fixture("ready", false);
  f.ctx.account.workspaceSession = async () => null;
  f.ctx.account.deployment = async () => ({
    deploymentOrigin: "https://cloud.example.test",
    managerOrigin: "https://cloud.example.test/accounts",
    activeManagerOrigin: null,
  });
  const access = await workspaceAccess(f.ctx);
  expect(deployedName({}, access)).toBe("cloud.example.test");
  expect(await deployedStatus(access)).toMatchObject({
    state: "Setup required",
    error: expect.stringContaining("Sign in"),
  });
  await expect(openDeployedMachine.run(f.ctx, { machineId: f.machine.id })).rejects.toThrow("Sign in");
  expect(f.requests).toEqual([]);
  expect(await workspaceAccess(f.ctx, "legacy")).toBe(f.ctx.connections);
});

test("a signed-in user lists, opens a preview and queues shutdown with no controller connection", async () => {
  const f = fixture("ready", false);
  const session = {
    managerOrigin: "https://cloud.example.test/accounts",
    accountId: "account-a",
    deviceId: "device-a",
    generation: "session-a",
  };
  let current = session;
  const previewUrl = `${session.managerOrigin}/v1/preview/${f.machine.id}/web/${Date.parse(f.invitation.expiresAt)}/${"a".repeat(43)}`;
  const cloudRequests: Array<{ method: string; path: string }> = [];
  f.ctx.account.workspaceSession = async () => current;
  f.ctx.account.workspaceRequest = async ({ expected, method, path }) => {
    expect(expected).toEqual(session);
    cloudRequests.push({ method, path });
    if (path === "/v1/workspaces?limit=100") return { status: 200, body: { items: [f.machine], next_cursor: null } };
    if (path.endsWith("/previews")) return { status: 200, body: [{ name: "web", port: 8080 }] };
    if (path.endsWith("/previews/web"))
      return { status: 200, body: { url: previewUrl, expires_at: f.invitation.expiresAt } };
    if (path.endsWith("/cancel")) return { status: 200, body: { ...f.machine, state: "canceled" } };
    return { status: 200, body: f.machine };
  };
  f.ctx.automation.enqueue = async (input) => {
    expect(input.input?.params).toEqual({ machineId: f.machine.id, expectedCloudSignIn: session.generation });
    return { id: "run-id" } as Awaited<ReturnType<typeof f.ctx.automation.enqueue>>;
  };

  const resource = await f.row();
  expect(resource?.metadata).toMatchObject({ canStop: true, canOpenPreview: true });
  await openDeployedPreview.run(f.ctx, { machineId: f.machine.id });
  expect(f.opened).toEqual([{ kind: "href", href: previewUrl }]);
  await stopDeployedWorkspace.run(f.ctx, { machineId: f.machine.id, confirmed: true });
  const input = { machineId: f.machine.id, expectedCloudSignIn: session.generation };
  current = { ...session, generation: "session-b" };
  await expect(openDeployedPreview.run({ ...f.ctx, resource }, {})).rejects.toThrow("Cloud sign-in changed");
  await expect(stopDeployedWorkspace.run(f.ctx, { ...input, confirmed: true })).rejects.toThrow(
    "Cloud sign-in changed",
  );
  await expect(stopDeployedWorkspaceWorker.run(f.ctx, input)).rejects.toThrow("Cloud sign-in changed");
  expect(cloudRequests.some(({ path }) => path.endsWith("/cancel"))).toBe(false);
  current = session;
  expect(await stopDeployedWorkspaceWorker.run(f.ctx, input)).toMatchObject({ state: "canceled" });
  expect(cloudRequests).toEqual([
    { method: "GET", path: "/v1/workspaces?limit=100" },
    { method: "GET", path: `/v1/workspaces/${f.machine.id}` },
    { method: "GET", path: `/v1/workspaces/${f.machine.id}/previews` },
    { method: "POST", path: `/v1/workspaces/${f.machine.id}/previews/web` },
    { method: "POST", path: `/v1/workspaces/${f.machine.id}/cancel` },
  ]);
  expect(f.requests).toEqual([]);
});

test("retrying a signed-in launch with a new invocation reuses the saved request after a lost reply", async () => {
  const f = fixture("queued", false);
  f.ctx.account.workspaceSession = async () => ({
    managerOrigin: "https://cloud.example.test/accounts",
    accountId: "account-a",
    deviceId: "device-a",
    generation: "session-a",
  });
  const requests: { key?: string; body: unknown }[] = [];
  f.ctx.account.workspaceRequest = async ({ idempotencyKey, body }) => {
    requests.push({ key: idempotencyKey, body });
    if (requests.length === 1) throw new Error("Connection interrupted");
    return { status: 201, body: f.machine };
  };
  const input = { template: "web@1", expectedCloudSignIn: "session-a" };
  await expect(launchDeployedWorkspace.run(f.ctx, { ...input, requestId: "original" })).rejects.toThrow(
    "Connection interrupted",
  );
  expect(await launchDeployedWorkspace.run(f.ctx, { ...input, requestId: "reopened" })).toMatchObject({
    machineId: f.machine.id,
  });
  expect(requests[1]).toEqual(requests[0]);
  expect(requests[1]?.key).toBe("original");
  await launchDeployedWorkspace.run(f.ctx, { ...input, requestId: "delivery-lost" });
  expect(requests[2]?.key).toBe("original");
  await acknowledgeDeployedLaunch.run(f.ctx, { ...input, requestId: "original" });
  await launchDeployedWorkspace.run(f.ctx, { ...input, requestId: "another" });
  expect(requests[3]?.key).toBe("another");
});

test("a palette launch retries an interrupted request and a later successful invocation gets a new launch key", async () => {
  const f = fixture("queued", false);
  f.ctx.account.workspaceSession = async () => ({
    managerOrigin: "https://cloud.example.test/accounts",
    accountId: "account-a",
    deviceId: "device-a",
    generation: "session-a",
  });
  const keys: Array<string | undefined> = [];
  f.ctx.account.workspaceRequest = async ({ idempotencyKey }) => {
    keys.push(idempotencyKey);
    if (keys.length === 1) throw new Error("Connection interrupted");
    return { status: 201, body: f.machine };
  };
  const input = { template: "web@1" };
  const launch = (invocationId: string) => launchDeployedWorkspace.run({ ...f.ctx, invocationId }, input);
  await expect(launch("original")).rejects.toThrow("Connection interrupted");
  expect(await launch("retry")).toMatchObject({ requestId: "original" });
  expect(await launch("new")).toMatchObject({ requestId: "new" });
  expect(keys).toEqual(["original", "original", "new"]);
});

test("a template chosen in the palette cannot launch after the active Cloud sign-in changes", async () => {
  const f = fixture("queued", false);
  const session = {
    managerOrigin: "https://cloud.example.test/accounts",
    accountId: "account-a",
    deviceId: "device-a",
    generation: "session-a",
  };
  let current: typeof session | null = session;
  const requests: string[] = [];
  f.ctx.account.workspaceSession = async () => current;
  f.ctx.account.workspaceRequest = async ({ method, path }) => {
    requests.push(method);
    if (path.startsWith("/v1/templates?"))
      return { status: 200, body: { items: [{ name: "web", version: "1", status: "active" }], next_cursor: null } };
    return { status: 201, body: f.machine };
  };
  const [choice]: Record<string, string>[] = await deployedTemplateChoices.run(f.ctx, {});
  const source = launchDeployedWorkspace.params?.template.options;
  const template = source && choice?.[source.valueField];
  if (!template) throw new Error("Expected a Cloud template choice");
  const launch = () => launchDeployedWorkspace.run({ ...f.ctx, invocationId: "palette" }, { template });

  current = null;
  await expect(launch()).rejects.toThrow("Cloud sign-in changed");
  current = { ...session, accountId: "account-b", generation: "session-b" };
  await expect(launch()).rejects.toThrow("Cloud sign-in changed");
  expect(f.requests).toEqual([]);
  expect(requests).toEqual(["GET"]);
  current = session;
  expect(await launch()).toMatchObject({ machineId: f.machine.id });
  expect(requests).toEqual(["GET", "POST"]);
});

test("native workspace logs discard data across a Cloud sign-in switch", async () => {
  const f = fixture("ready", false);
  let generation = "original";
  f.ctx.account.workspaceSession = async () => ({
    managerOrigin: "https://cloud.example.test/accounts",
    accountId: "account-a",
    deviceId: "device-a",
    generation,
  });
  const body = deployedWorkspaceLogsView.body;
  if (body.kind !== "file") throw new Error("Expected the native log view");
  expect(body.refreshEvents).toContain(accountEvents.changed);
  let reads = 0;
  f.ctx.account.workspaceRequest = async () => {
    reads++;
    generation = "new";
    return { status: 200, body: { items: [{ content: "private workspace log" }], next_cursor: null } };
  };
  const entry = {
    renderer: {
      rendererId: deployedWorkspaceLogsView.id,
      resource: {
        type: "deployed-machine",
        id: f.machine.id,
        metadata: { expectedCloudSignIn: "original" },
      },
    },
  };
  const load = () => body.load(f.ctx, entry);
  expect(await load()).toMatchObject({ emptyState: { title: expect.stringContaining("Cloud sign-in changed") } });
  expect(await load()).toMatchObject({ emptyState: { title: expect.stringContaining("Cloud sign-in changed") } });
  expect(reads).toBe(1);
  expect(f.requests).toEqual([]);
});

test("a copied Cloud workspace resource keeps its account binding without display metadata", async () => {
  const f = fixture("ready", false);
  let current = {
    managerOrigin: "https://cloud.example.test/accounts",
    accountId: "account-a",
    deviceId: "device-a",
    generation: "initial",
  };
  f.ctx.account.workspaceSession = async () => current;
  const { metadata: _display, ...copied } = projectDeployedMachineResource(
    f.ctx,
    f.machine,
    await workspaceAccess(f.ctx),
  );
  expect(deployedMachineId(copied.id)).toBe(f.machine.id);
  current = { ...current, generation: "renewed" };
  expect(workspaceSignIn(await workspaceAccess(f.ctx, selectedWorkspaceSignIn(copied)))).toBe("renewed");
  current = { ...current, accountId: "other-account", generation: "other" };
  await expect(workspaceAccess(f.ctx, selectedWorkspaceSignIn(copied))).rejects.toThrow("Cloud sign-in changed");
});

test("a retained connection-backed workspace still opens while signed in to Cloud", async () => {
  const f = fixture("ready", false);
  f.ctx.account.workspaceSession = async () => ({
    managerOrigin: "https://cloud.example.test/accounts",
    accountId: "account-a",
    deviceId: "device-a",
    generation: "cloud-session",
  });
  const retained = { id: f.machine.id, type: "deployed-machine" };
  expect(await workspaceAccess(f.ctx, selectedWorkspaceSignIn(retained))).toBe(f.ctx.connections);
  await openDeployedMachine.run({ ...f.ctx, resource: retained }, {});
  expect(f.requests).toHaveLength(1);
});

test("project test workspaces never offer a preview action", () => {
  const { machine } = fixture("ready", false);
  machine.metadata = { purpose: "remote-testing", project_template: "checks" };
  expect(canOpenDeployedPreview(machine, true)).toBe(false);
  machine.metadata = { purpose: "pstdio-preview", project_template: "docs" };
  expect(canOpenDeployedPreview(machine, true)).toBe(true);
});

test.each([
  "remote-testing",
  "pstdio-preview",
])("list shows the project template as a %s job changes state", async (purpose) => {
  const { ctx, machine } = fixture("queued", false);
  machine.template.name = "workspace-job";
  machine.metadata = { purpose, project_template: "docs-project" };
  for (const state of ["queued", "ready", "succeeded"] as const) {
    machine.state = state;
    const { rows } = await listDeployedMachines.run(ctx, {});
    expect(rows[0]).toMatchObject({ id: machine.id, template: "docs-project", state });
  }
});

test.each(["stop", "selection"])("a failed %s worker shows a safe reason on its machine row", async (operation) => {
  const { ctx, machine } = fixture("ready", false);
  const request = ctx.connections.request;
  ctx.connections.request = async () => {
    throw new Error("private diagnostic");
  };
  const failed =
    operation === "stop"
      ? stopDeployedWorkspaceWorker.run(ctx, { machineId: machine.id })
      : deployedSelectionWorker.run(ctx, { rowIds: [machine.id], remove: true });
  await expect(failed).rejects.toThrow("private diagnostic");
  ctx.connections.request = request;
  const { rows } = await listDeployedMachines.run(ctx, {});
  expect(rows[0]?.reason).toContain("Could not");
  expect(rows[0]?.reason).not.toContain("private diagnostic");
  machine.state = "canceled";
  machine.reason_code = "canceled_by_owner";
  const updated = await listDeployedMachines.run(ctx, {});
  expect(updated.rows[0]?.reason).toBe(
    operation === "stop" ? "canceled_by_owner" : "canceled_by_owner Could not remove this workspace.",
  );
});

test.each(["storage", "links"])("failed removal preserves the machine when %s is unavailable", async (failure) => {
  const { ctx, machine } = fixture("canceled", false);
  let removed = 0;
  ctx.resources.removed = async () => {
    removed++;
    if (failure === "links") throw new Error("Cannot remove links");
  };
  const commit = ctx.storage.records.commit;
  if (failure === "storage")
    ctx.storage.records.commit = async () => {
      ctx.storage.records.commit = commit;
      throw new Error("Cannot save dismissal");
    };
  await expect(deployedSelectionWorker.run(ctx, { rowIds: [machine.id], remove: true })).rejects.toThrow("Cannot");
  expect(removed).toBe(failure === "storage" ? 0 : 1);
  expect((await listDeployedMachines.run(ctx, {})).rows[0]).toMatchObject({
    id: machine.id,
    reason: "Could not remove this workspace.",
  });
});

test("a removal interrupted before link cleanup stays visible and can resume", async () => {
  const { ctx, machine } = fixture("canceled", false);
  const key = dismissedDeployedMachineKey(machine.id, await workspaceAccess(ctx));
  await savePreference(ctx.storage, key, randomUUID());
  expect((await listDeployedMachines.run(ctx, {})).rows[0]?.id).toBe(machine.id);
  let removed = 0;
  ctx.resources.removed = async () => {
    removed++;
  };
  await deployedSelectionWorker.run(ctx, { rowIds: [machine.id], remove: true });
  expect(removed).toBe(1);
  expect(await preference(ctx.storage, key)).toBe(true);
  expect((await listDeployedMachines.run(ctx, {})).rows).toEqual([]);
});

test("a superseded worker reports incomplete removal while a claim is pending", async () => {
  const { ctx, machine } = fixture("canceled", false);
  const key = dismissedDeployedMachineKey(machine.id, await workspaceAccess(ctx));
  ctx.resources.removed = async () => {
    await savePreference(ctx.storage, key, randomUUID());
  };
  await expect(deployedSelectionWorker.run(ctx, { rowIds: [machine.id], remove: true })).rejects.toThrow("superseded");
  expect((await listDeployedMachines.run(ctx, {})).rows[0]?.id).toBe(machine.id);
});

test("replaying a removal keeps a previously dismissed machine hidden", async () => {
  const { ctx, machine } = fixture("canceled", false);
  let attempts = 0;
  ctx.resources.removed = async () => {
    if (++attempts > 1) throw new Error("Already removed");
  };
  const remove = () => deployedSelectionWorker.run(ctx, { rowIds: [machine.id], remove: true });
  await remove();
  await remove();
  expect(attempts).toBe(1);
  expect((await listDeployedMachines.run(ctx, {})).rows).toEqual([]);
});
