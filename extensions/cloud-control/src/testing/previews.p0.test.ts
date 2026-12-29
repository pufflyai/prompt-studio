import { expect, test } from "bun:test";
import { makeCommandContext } from "@pstdio/sdk/testing";
import { workspaceAccess } from "../deployed-controller";
import { stopDeployedWorkspace, stopDeployedWorkspaceWorker } from "../deployed-machine";
import { readWorkspaceLogs } from "../deployed-machine-output";
import { openDeployedPreview } from "../deployed-preview";
import { deployedMachineId, selectedWorkspaceSignIn, workspaceMutationSignIn } from "../lab-navigation";
import { runnerKey } from "./cloud-runner";
import { linkPreview, openPreviewResource, previewResources, resolvePreviews } from "./previews";
import { createRunStorage } from "./run-storage-fixture";
import type { RunRecord } from "./runs";

const session = { type: "session", id: "session", extensionId: "pstdio", projectId: "project" };
const preview = (id: string) => ({
  type: "preview",
  id,
  extensionId: "pstdio.cloud-control",
  projectId: "project",
});

async function fixture() {
  const storage = createRunStorage();
  const save = async (runId: string, changes: Partial<RunRecord> = {}, signedIn = true) => {
    await storage.set(`run:${runId}`, {
      runId,
      environmentId: `workspace-${runId}`,
      requestId: runId,
      conversationId: runId,
      command: "make serve",
      root: "/repo",
      startedAt: new Date().toISOString(),
      timeoutSeconds: 3600,
      kind: "preview",
      name: `Preview ${runId}`,
      ...changes,
    });
    if (signedIn) await storage.set(runnerKey(runId), { account: "a".repeat(43) });
  };
  await save("live");
  await save("stopped", {
    summary: {
      runId: "stopped",
      environmentId: "workspace-stopped",
      status: "canceled",
      exitCode: null,
      durationMs: 1,
      logPath: null,
      tail: "",
    },
  });
  await save("expired", { startedAt: "2026-01-01T00:00:00Z" });
  await save("tests", { kind: undefined, name: undefined });
  const context = (resource?: ReturnType<typeof preview>) =>
    makeCommandContext({
      projectId: "project",
      params: {},
      storage,
      overrides: { extensionId: "pstdio.cloud-control", resource },
    });
  return { context, ctx: context(), save };
}

test("linked previews open their Cloud workspace while they run", async () => {
  const { context, ctx } = await fixture();
  const resolved = await resolvePreviews.run(ctx, {
    resources: ["live", "stopped", "expired", "tests", "missing"].map(preview),
  });
  expect(resolved.map(({ resource, target }) => [resource.id, resource.label, Boolean(target)])).toEqual([
    ["live", "Preview live", true],
    ["stopped", "Preview stopped", false],
    ["expired", "Preview expired", false],
  ]);
  const machine = {
    type: "deployed-machine",
    id: `cloud.${"a".repeat(43)}.workspace-live`,
    metadata: { projectPreview: true, canStop: true },
  };
  expect(resolved[0]?.target).toMatchObject({ kind: "page", page: { id: "deployed-machine" }, resource: machine });
  expect(await openPreviewResource.run(context(preview("live")), {})).toMatchObject({ resource: machine });
  expect(await openPreviewResource.run(context(preview("stopped")), {})).toBeNull();
});

test("a preview from a manual runner opens, reads and stops through that runner's connection", async () => {
  const { context, save } = await fixture();
  await save("manual", {}, false);
  const ctx = context(preview("manual"));
  // The device is also signed in to Cloud, which does not own this workspace.
  ctx.account.workspaceSession = async () => ({
    managerOrigin: "https://cloud.example.test/accounts",
    accountId: "account",
    deviceId: "device",
    generation: "cloud-session",
  });
  const target = await openPreviewResource.run(ctx, {});
  const resource = target?.resource;
  expect(resource).toMatchObject({ type: "deployed-machine", metadata: { projectPreview: true, canStop: true } });
  const machineId = deployedMachineId(resource?.id)!;
  expect(machineId).toBe("workspace-manual");

  const requests: string[] = [];
  const machine = {
    id: machineId,
    state: "ready",
    change_cursor: 1,
    metadata: { purpose: "pstdio-preview" },
    template: { name: "prompt-studio-preview-branch" },
  };
  ctx.connections.request = async (connection, { method, path }) => {
    requests.push(`${connection} ${method} ${path.split("?")[0]}`);
    let body: unknown = machine;
    if (path.includes("/logs")) body = { items: [{ content: "server ready" }], next_cursor: null };
    if (path.endsWith("/cancel")) body = { ...machine, state: "canceled" };
    return { status: 200, headers: {}, body: body as never };
  };
  // The page passes its own ID, with or without the prefix.
  expect(selectedWorkspaceSignIn(resource, machineId)).toBe("runner");
  const access = await workspaceAccess(ctx, selectedWorkspaceSignIn(undefined, resource?.id));
  expect(await readWorkspaceLogs(access, machineId)).toBe("server ready");

  // The test has no Preview URL helper, so opening stops only after the workspace is found.
  await expect(openDeployedPreview.run({ ...ctx, resource }, { machineId: resource?.id })).rejects.toThrow(
    "Preview URL helper",
  );

  let queued: { machineId: string; expectedCloudSignIn?: string } | undefined;
  ctx.automation.enqueue = async (request) => {
    queued = request.input?.params as typeof queued;
    return { id: "stop" } as never;
  };
  const expectedCloudSignIn = workspaceMutationSignIn(resource);
  await stopDeployedWorkspace.run({ ...ctx, resource }, { machineId, expectedCloudSignIn, confirmed: true });
  await stopDeployedWorkspaceWorker.run(ctx, queued!);
  expect(requests).toEqual([
    "pocketcoder GET /v1/workspaces/workspace-manual/logs",
    "pocketcoder GET /v1/workspaces/workspace-manual",
    "pocketcoder POST /v1/workspaces/workspace-manual/cancel",
  ]);
});

test("the link picker finds running previews by name", async () => {
  const { ctx } = await fixture();
  const query = async (text: string) =>
    (
      await previewResources.query(ctx, {
        providerId: "previews",
        query: text,
        limit: 20,
        renderer: { rendererId: "search" },
      })
    ).items.map(({ id }) => id);
  expect(await query("")).toEqual(["live"]);
  expect(await query("PREVIEW li")).toEqual(["live"]);
  expect(await query("other")).toEqual([]);
});

test("previews link to a ticket or the calling session without replacing a saved role", async () => {
  const { ctx } = await fixture();
  const ticket = { type: "ticket", id: "tk", extensionId: "pstdio.planner", projectId: "project" };
  const links = async (resource: typeof session) =>
    (await ctx.resources.queryAnchors({ resource })).items.map(({ target }) => [target.id, target.role]);

  await linkPreview.run(ctx, { workspaceId: "workspace-live", sessionId: "session" });
  expect(await links(session)).toEqual([["live", "context"]]);

  await ctx.resources.addAnchors(ticket, [{ ...preview("live"), role: "result" }]);
  await linkPreview.run(ctx, { runId: "live", from: ticket, sessionId: "session" });
  expect(await links(ticket)).toEqual([["live", "result"]]);

  await expect(linkPreview.run(ctx, { runId: "tests", from: ticket })).rejects.toThrow("Unknown preview");
  await expect(linkPreview.run(ctx, { runId: "live" })).rejects.toThrow("--from");
  await expect(linkPreview.run(ctx, { runId: "live", from: { ...ticket, projectId: "other" } })).rejects.toThrow(
    "this project",
  );
});
