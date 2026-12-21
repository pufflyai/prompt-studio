import { expect, test } from "bun:test";
import { makeCommandContext } from "@pstdio/sdk/testing";
import { openPromptStudio } from "./branch-commands";
import { recoveryApi, runnerKey } from "./cloud-runner";
import { createEnvironmentCommand, status } from "./commands";
import { runDeps } from "./context";
import { createRunStorage as createMemoryStorage } from "./run-storage-fixture";
import { isDefinitiveSubmissionRejection } from "./run-submission";

const session = {
  managerOrigin: "https://cloud.example.test/accounts",
  accountId: "account-a",
  deviceId: "device",
  generation: "a".repeat(43),
};
const id = "4ee84dc4-afed-400c-bdd9-ae8a34c80812";
const limits = { maxCpu: 4, maxMemoryGiB: 8, maxDiskGiB: 32 };
function fixture(code = 200) {
  const ctx = makeCommandContext({ storage: createMemoryStorage(), projectId: "project", params: {} });
  ctx.settings.all = async () => ({});
  ctx.account.workspaceSession = async () => session;
  const calls: Parameters<typeof ctx.account.workspaceRequest>[0][] = [];
  ctx.account.workspaceRequest = async (input) => {
    expect(input.expected).toEqual(session);
    calls.push(input);
    if (input.path.endsWith("/jobs") && input.method === "GET")
      return {
        status: code,
        body: {
          available: true,
          limits,
          preview: true,
        },
      };
    const deadline = Date.now() + 30000;
    if (input.path.includes("/previews/"))
      return {
        status: 200,
        body: {
          workspaceId: id,
          url: `${session.managerOrigin}/v1/preview/${id}/web/${deadline}/${"a".repeat(43)}`,
          expires_at: new Date(deadline).toISOString(),
        },
      };
    if (input.method === "POST") return { status: 200, body: { id, state: "queued" } };
    return { status: 200, body: { items: [], next_cursor: null } };
  };
  return { ctx, calls };
}
test("Cloud login discovers workspace limits without operator credentials", async () => {
  const { ctx, calls } = fixture();
  expect(await status.run(ctx, {})).toMatchObject({ available: true, limits, preview: true });
  expect(calls.map((c) => c.path)).toEqual(["/v1/workspaces/jobs", "/v1/workspaces?limit=100"]);
  await expect(createEnvironmentCommand.run(ctx, {})).rejects.toThrow("fresh workspace");
  await openPromptStudio.run(ctx, { workspaceId: id });
  expect(calls.at(-1)?.path).toBe(`/v1/workspaces/${id}/previews/web`);
});
test("missing hosted runner reports rollout separately from credentials", async () => {
  const { ctx, calls } = fixture(404);
  expect(await status.run(ctx, {})).toMatchObject({
    available: false,
    problems: [expect.stringContaining("does not support project jobs")],
  });
  expect(calls).toHaveLength(1);
});
test("an explicit operator configuration never falls through to Cloud", async () => {
  const { ctx, calls } = fixture();
  ctx.settings.all = async () => ({ storageBucket: "operator-bucket" });
  expect(await status.run(ctx, {})).toMatchObject({ available: false });
  expect(calls).toHaveLength(0);
});

test("recovery stays with the original account and deployment even after settings change", async () => {
  const { ctx, calls } = fixture();
  const runId = crypto.randomUUID();
  await ctx.storage.set(runnerKey(runId), (await runDeps(ctx, { recover: false })).binding!);
  ctx.settings.all = async () => ({ storageBucket: "operator" });
  const before = calls.length;
  ctx.account.workspaceSession = async () => ({ ...session, managerOrigin: "https://another.example.test/accounts" });
  await expect(runDeps(ctx, { runId, recover: false })).rejects.toThrow("Switch back");
  ctx.account.workspaceSession = async () => ({ ...session, accountId: "account-b" });
  await expect(recoveryApi(ctx, runId)).rejects.toThrow("Switch back");
  expect(calls).toHaveLength(before);
  ctx.account.workspaceSession = async () => session;
  const deps = await runDeps(ctx, { runId, recover: false });
  expect(deps.binding).toBeDefined();
  const api = await recoveryApi(ctx, runId);
  await api({ method: "POST", path: `/v1/workspaces/${id}/cancel` });
  expect(calls.slice(before).map((c) => c.path)).toEqual([`/v1/workspaces/${id}/cancel`]);
});

test("collectors refresh the owner login, ignore broken launch preferences and refuse other accounts", async () => {
  const { ctx } = fixture();
  const runId = crypto.randomUUID();
  await ctx.storage.set(runnerKey(runId), (await runDeps(ctx, { recover: false })).binding!);
  const launch = await runDeps(ctx, { recover: false });
  const collecting = await runDeps(ctx, { runId, recover: false });
  const refreshed = { ...session, generation: "b".repeat(43) };
  ctx.account.workspaceSession = async () => refreshed;
  ctx.account.workspaceRequest = async (input) => {
    expect(input.expected).toEqual(refreshed);
    return { status: 200, body: { phase: "done" } };
  };
  const read = { method: "GET" as const, path: `/v1/workspaces/${id}` };
  expect(await collecting.api(read)).toEqual({ phase: "done" });
  await expect(launch.api(read)).rejects.toMatchObject({ status: 401 });
  const submit = { method: "POST" as const, path: `/v1/workspaces/${id}/requests` };
  expect(
    await launch.api(submit).then(
      () => null,
      (error) => isDefinitiveSubmissionRejection(error, true),
    ),
  ).toBe(true);
  ctx.account.workspaceRequest = async () => ({ status: 401, body: {} });
  expect(
    await collecting.api(submit).then(
      () => null,
      (error) => isDefinitiveSubmissionRejection(error, true),
    ),
  ).toBe(false);
  ctx.settings.all = async () => ({ testCommand: "", timeoutMinutes: 0 });
  await runDeps(ctx, { runId, recover: false });
  ctx.account.workspaceSession = async () => ({ ...refreshed, accountId: "account-b" });
  await expect(collecting.api(read)).rejects.toMatchObject({ status: 401 });
});

test("only explicit pre-admission rejections prove that a submission never started", async () => {
  const { ctx } = fixture();
  const deps = await runDeps(ctx, { recover: false });
  const submit = { method: "POST" as const, path: `/v1/workspaces/${id}/requests` };
  for (const [code, definitive] of [
    ["runner.admission_paused", true],
    ["unavailable", false],
  ] as const) {
    ctx.account.workspaceRequest = async () => ({ status: 503, body: { error: { code, message: "Unavailable" } } });
    expect(
      await deps.api(submit).then(
        () => null,
        (error) => isDefinitiveSubmissionRejection(error, true),
      ),
    ).toBe(definitive);
  }
});

test("the CLI refuses an invitation from an older Cloud deployment", async () => {
  const { ctx } = fixture();
  ctx.account.workspaceRequest = async () => ({
    status: 200,
    body: {
      url: "https://preview.example.test/.pc/open?token=fixture",
      expires_at: new Date(Date.now() + 30000).toISOString(),
    },
  });
  await expect(openPromptStudio.run(ctx, { workspaceId: id })).rejects.toThrow("stable");
});
