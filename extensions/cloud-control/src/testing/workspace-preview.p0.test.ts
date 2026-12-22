import { expect, spyOn, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeCommandContext } from "@pstdio/sdk/testing";
import { workspaceProjectKey } from "./environments";
import { localProcess } from "./process-fixture";
import { createRunStorage } from "./run-storage-fixture";
import { readRun } from "./runs";
import { previewWorkspace } from "./workspace-preview";

const selection = { projectId: "project", extensionId: "pstdio", type: "workspace", id: "selected" };
const ready = { ...selection, executionKind: "local", providerState: "ready", rootPath: "/selected" } as const;

test("Run preview never substitutes the default workspace for a missing, foreign or unavailable selection", async () => {
  const ctx = makeCommandContext({ projectId: selection.projectId, params: {}, storage: createRunStorage() });
  ctx.workspaces.getDefault = async () => {
    throw new Error("Unexpected default lookup");
  };
  for (const resource of [
    undefined,
    { ...selection, projectId: "other" },
    { ...selection, extensionId: "other" },
    { ...selection, type: "ticket" },
    { ...selection, metadata: { workspaceReadOnly: true } },
  ]) {
    await expect(previewWorkspace.run({ ...ctx, resource }, {})).rejects.toThrow("ready local workspace");
  }
  for (const workspace of [
    null,
    { ...ready, id: "default" },
    { ...ready, projectId: "other" },
    { ...ready, executionKind: "remote" as const },
    { ...ready, providerState: "provisioning" as const },
    { ...ready, device: { ownerId: "other", id: "remote", name: "Remote" } },
    { ...ready, initializing: true },
    { ...ready, setupError: "failed" },
    { ...ready, rootPath: "" },
  ]) {
    ctx.workspaces.get = async () => workspace;
    await expect(previewWorkspace.run({ ...ctx, resource: selection }, {})).rejects.toThrow("ready local workspace");
  }
});

test("Run preview requires the signed-in Cloud runner", async () => {
  const ctx = makeCommandContext({ projectId: selection.projectId, params: {}, storage: createRunStorage() });
  ctx.workspaces.get = async () => ready;
  ctx.settings.all = async () => ({});
  ctx.account.workspaceSession = async () => null;
  await expect(previewWorkspace.run({ ...ctx, resource: selection }, {})).rejects.toThrow("Sign in");
  ctx.settings.all = async () => ({ previewBridgePath: "manual" });
  await expect(previewWorkspace.run({ ...ctx, resource: selection }, {})).rejects.toThrow("signed-in Cloud");
});

test("Run preview submits the selected working copy and opens its account-scoped Cloud machine", async () => {
  const root = await mkdtemp(join(tmpdir(), "workspace-preview-"));
  const ctx = makeCommandContext({
    projectId: selection.projectId,
    params: {},
    storage: createRunStorage(),
    overrides: {
      process: localProcess,
      workspaceId: "default",
      resource: selection,
      extensionId: "pstdio.cloud-control",
    },
  });
  ctx.workspaces.getDefault = async () => {
    throw new Error("Unexpected default lookup");
  };
  ctx.settings.all = async () => ({});
  ctx.account.workspaceSession = async () => ({
    managerOrigin: "https://cloud.example.test",
    accountId: "user",
    deviceId: "device",
    generation: "a".repeat(43),
  });
  const id = crypto.randomUUID();
  const url = "https://transfer.example.test/upload";
  const machine = {
    id,
    external_id: "",
    state: "queued",
    metadata: { purpose: "pstdio-preview", [workspaceProjectKey]: selection.projectId },
  };
  const preview = { name: "docs", command: "make serve", cpu: "1", memory: "1Gi", diskGiB: 2, port: 4321 };
  let submitted: unknown, opened: unknown, collected: unknown;
  ctx.account.workspaceRequest = async (input) => {
    if (input.path === "/v1/workspaces/jobs") {
      if (input.method === "GET")
        return {
          status: 200,
          body: { available: true, preview: true, limits: { maxCpu: 2, maxMemoryGiB: 2, maxDiskGiB: 4 } },
        };
      submitted = input.body;
      machine.external_id = `pstdio-preview-${input.idempotencyKey}`;
    } else if (input.path === "/v1/workspaces/transfers") return { status: 200, body: { url } };
    else expect(input.path).toBe(`/v1/workspaces/${id}`);
    return { status: 200, body: machine };
  };
  ctx.navigation.open = (target) => {
    opened = target;
  };
  ctx.automation.enqueue = async (input) => {
    collected = input.input?.params;
    return { id: "collector" } as Awaited<ReturnType<typeof ctx.automation.enqueue>>;
  };
  const upload = spyOn(globalThis, "fetch").mockResolvedValue(new Response(null));
  try {
    await localProcess.runOrThrow({ command: ["git", "-C", root, "init", "-q"] });
    const config = join(root, ".pstdio/cloud.json");
    await Bun.write(config, JSON.stringify({ tests: {} }));
    ctx.workspaces.get = async () => ({ ...ready, rootPath: join(root, ".pstdio") });
    await expect(previewWorkspace.run(ctx, {})).rejects.toThrow("root of a Git repository");
    ctx.workspaces.get = async (id) => (id === selection.id ? { ...ready, rootPath: root } : null);
    await expect(previewWorkspace.run(ctx, {})).rejects.toThrow("create-cloud-preview-template");
    expect(upload).not.toHaveBeenCalled();
    await Bun.write(config, JSON.stringify({ preview }));
    const result = await previewWorkspace.run(ctx, {});
    expect(upload).toHaveBeenCalledWith(url, expect.objectContaining({ method: "PUT", redirect: "error" }));
    expect(submitted).toMatchObject({
      kind: "preview",
      command: "make serve",
      template: { name: "docs", port: 4321 },
      projectId: "project",
    });
    expect(result.workspaceId).toBe(id);
    expect(collected).toEqual({ runId: result.runId });
    expect(await readRun(ctx.storage, result.runId)).toMatchObject({ root, timeoutSeconds: 3600, stopAfterRun: true });
    expect(opened).toMatchObject({
      kind: "page",
      page: { id: "deployed-machine" },
      resource: {
        id: expect.stringMatching(/^cloud\./),
        label: machine.external_id,
        metadata: { projectPreview: true, canStop: true },
      },
    });
  } finally {
    upload.mockRestore();
    await rm(root, { recursive: true, force: true });
  }
});
