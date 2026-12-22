import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { workQueue } from "../cloud-records";
import { RunnerSignInChangedBeforeDispatch } from "./cloud-runner";
import type { Api } from "./connection";
import { cleanupRunEnvironment } from "./environment-cleanup";
import { activeRun, claimEnvironment } from "./environments";
import { localProcess } from "./process-fixture";
import { createRunStorage, seedRun, seedWork } from "./run-storage-fixture";
import { checkRun, listRuns, type RunDeps, startRun } from "./runs";

let root: string;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "remote-testing-claims-"));
  await writeFile(join(root, "source.txt"), "source");
  for (const args of [
    ["init", "-q"],
    ["add", "."],
    ["-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "-qm", "source"],
  ])
    await localProcess.runOrThrow({ command: ["git", "-C", root, ...args] });
});
afterAll(() => rm(root, { recursive: true, force: true }));

function runDeps(api: Api, store: ReturnType<typeof createRunStorage>) {
  return {
    projectId: "project",
    api,
    async cleanupEnvironment(input) {
      await cleanupRunEnvironment({ api, store }, input);
    },
    store,
    process: localProcess,
    settings: {
      templateName: "tests",
      templateVersion: "1",
      testCommand: "bun test",
      timeoutMinutes: 1,
      storageBucket: "fixture",
      signerAccount: "fixture",
    },
    publishTemplate: async () => ({ name: "branch", version: "1" }),
    storage: {
      upload: async () => {},
      signedUrl: async () => "http://localhost/source",
      download: async () => new Uint8Array(),
    },
    saveLog: async () => "run.log",
  } satisfies RunDeps;
}

test("Cloud rejects an unsupported run duration before provisioning", async () => {
  const deps = runDeps(async () => {
    throw new Error("The controller should not be called");
  }, createRunStorage());
  await expect(
    startRun(
      {
        ...deps,
        binding: { account: "account", limits: { maxCpu: 4, maxMemoryGiB: 8, maxDiskGiB: 32 }, preview: true },
      },
      { root, timeoutMinutes: 121 },
    ),
  ).rejects.toThrow("Cloud workspace commands can last at most 90 minutes.");
});

const branchInputs = [{ ref: "HEAD" }, { branchTemplate: true }, { kind: "preview" as const }];
const checkBranchClaim = async (input: (typeof branchInputs)[number]) => {
  const store = createRunStorage();
  const provisioning = Promise.withResolvers<void>();
  const ready = Promise.withResolvers<void>();
  const requests: string[] = [];
  const environment = {
    id: "branch-env",
    state: "provisioning",
    change_cursor: 0,
    metadata: { purpose: "remote-testing", pstdio_cloud_workspaces_project_id: "project" },
  };
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      requests.push(`${request.method} ${path}`);
      if (path.endsWith("/changes")) {
        provisioning.resolve();
        await ready.promise;
        return Response.json({ workspace: { ...environment, state: "ready" } });
      }
      if (path.includes("/requests/"))
        return Response.json({
          finalizedAt: new Date().toISOString(),
          acceptance: { execution: {} },
          outcome: { finalResponse: 'REMOTE_TEST_RESULT {"exitCode":0,"durationMs":1,"timedOut":false}' },
        });
      return Response.json(environment);
    },
  });
  const api: Api = async ({ path, method, body }) => {
    const response = await fetch(new URL(path, server.url), {
      method,
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return response.json() as never;
  };
  const deps = runDeps(api, store);
  const running = startRun(deps, { root, ...input });
  try {
    // Report archive failures even when setup never reaches the controller.
    void running.catch(provisioning.reject);
    await provisioning.promise;
    const claim = await activeRun(store, environment.id);
    expect(claim).toBeString();
    await expect(startRun(deps, { root, environmentId: environment.id })).rejects.toThrow("another test run");
    ready.resolve();
    const { record } = await running;
    expect(claim).toBe(record.runId);
    expect((await checkRun(deps, record))?.status).toBe("passed");
    expect(await activeRun(store, environment.id)).toBeNull();
    expect(requests.filter((request) => request === "POST /v1/workspaces/branch-env/requests")).toHaveLength(1);
    expect(requests).toContain("POST /v1/workspaces/branch-env/cancel");
  } finally {
    ready.resolve();
    await running.catch(() => {});
    server.stop(true);
  }
};

// Cold Git and tar processes on Windows can exhaust the 15 s default before provisioning starts.
test.each(branchInputs)(
  "a branch run owns its environment through provisioning and collection (%j)",
  checkBranchClaim,
  process.platform === "win32" ? 45_000 : undefined,
);

test.each([
  { branchTemplate: false, otherOwner: false },
  { branchTemplate: false, otherOwner: true },
  { branchTemplate: true, otherOwner: false },
  { branchTemplate: true, otherOwner: true },
])("unacknowledged submissions preserve workspace ownership (%j)", async ({ branchTemplate, otherOwner }) => {
  const store = createRunStorage();
  const requests: string[] = [];
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      requests.push(path);
      if (path === "/v1/workspaces" && otherOwner) await claimEnvironment(store, "branch-env", "other-running-run");
      if (path.endsWith("/requests")) return new Response("Submission failed", { status: 503 });
      return Response.json({
        id: "branch-env",
        state: "ready",
        metadata: {
          purpose: "remote-testing",
          pstdio_cloud_workspaces_project_id: "project",
        },
      });
    },
  });
  const api: Api = async ({ path, method, body }) => {
    const response = await fetch(new URL(path, server.url), {
      method,
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) throw new Error(await response.text());
    return response.json() as never;
  };
  try {
    const deps = {
      ...runDeps(api, store),
      changed: async () => {
        throw new Error("Notification failed");
      },
    };
    await expect(startRun(deps, { root, branchTemplate })).rejects.toThrow(
      otherOwner ? "another test run" : "Submission failed",
    );
    expect(requests.includes("/v1/workspaces/branch-env/cancel")).toBe(false);
    const records = await listRuns(store);
    expect(await activeRun(store, "branch-env")).toBe(otherOwner ? "other-running-run" : records[0]?.runId);
    expect(records).toHaveLength(otherOwner ? 0 : 1);
    if (!otherOwner) {
      const record = records[0]!;
      expect(record.summary).toBeUndefined();
      expect(record.submissionPending).toBe(true);
      expect(await claimEnvironment(store, "branch-env", "competing-run")).toBe(false);
    }
  } finally {
    server.stop(true);
  }
});

test.each(["synchronous", "asynchronous"])("an accepted run survives notification failure (%s)", async (mode) => {
  const store = createRunStorage();
  const requests: string[] = [];
  const api: Api = async ({ method, path }) => {
    requests.push(`${method} ${path}`);
    return {
      id: "accepted-env",
      state: "ready",
      metadata: { purpose: "remote-testing", pstdio_cloud_workspaces_project_id: "project" },
    } as never;
  };
  const deps = {
    ...runDeps(api, store),
    changed() {
      const error = new Error("Notification failed");
      if (mode === "synchronous") throw error;
      return Promise.reject(error);
    },
  };
  const { record } = await startRun(deps, { root });
  expect(await activeRun(store, record.environmentId)).toBe(record.runId);
  expect((await listRuns(store))[0]).toMatchObject({ runId: record.runId, requestId: record.requestId });
  expect(record.summary).toBeUndefined();
  expect(requests.filter((request) => request.endsWith("/requests"))).toHaveLength(1);
  expect(requests).not.toContain("POST /v1/workspaces/accepted-env/cancel");
});

test("a recovered setup cannot submit after its original caller resumes", async () => {
  const store = createRunStorage();
  const entered = Promise.withResolvers<void>();
  const ready = Promise.withResolvers<void>();
  let submissions = 0;
  const environment = {
    id: "env",
    state: "provisioning",
    change_cursor: 0,
    metadata: { purpose: "remote-testing", pstdio_cloud_workspaces_project_id: "project" },
  };
  const api: Api = async ({ path }) => {
    if (path.includes("/changes?")) {
      entered.resolve();
      await ready.promise;
      return { workspace: { ...environment, state: "ready" } } as never;
    }
    if (path.endsWith("/requests")) submissions++;
    return environment as never;
  };
  const deps = runDeps(api, store);
  const pending = startRun(deps, { root, environmentId: "env" });
  await entered.promise;
  const claims = workQueue<{ runId: string; setup?: { until: number; stop: boolean } }>(store, "environment-claims");
  const claim = await claims.lookup("env");
  expect(claim?.setup?.until).toBeGreaterThan(Date.now());
  await seedWork(store, "environment-claims", "env", { runId: claim!.runId, setup: { until: 0, stop: false } });
  ready.resolve();
  await expect(pending).rejects.toThrow("setup");
  expect(submissions).toBe(0);
  expect((await listRuns(store))[0]?.summary?.status).toBe("error");
});

test("submission acknowledgement preserves a concurrently collected result", async () => {
  const store = createRunStorage();
  const api: Api = async ({ path }) => {
    if (path.endsWith("/requests")) {
      const record = (await listRuns(store))[0]!;
      await seedRun(store, `run:${record.runId}`, {
        ...record,
        summary: {
          runId: record.runId,
          environmentId: "env",
          status: "passed",
          exitCode: 0,
          durationMs: 10,
          logPath: "run.log",
          tail: "finished",
        },
      });
    }
    return {
      id: "env",
      state: "ready",
      metadata: { purpose: "remote-testing", pstdio_cloud_workspaces_project_id: "project" },
    } as never;
  };
  const { record } = await startRun(runDeps(api, store), { root });
  expect((await listRuns(store))[0]).toMatchObject({
    runId: record.runId,
    submissionPending: false,
    summary: { status: "passed", logPath: "run.log" },
  });
});

test("a lost submission reply preserves a concurrently saved timeout", async () => {
  const store = createRunStorage();
  const api: Api = async ({ path }) => {
    if (path.endsWith("/requests")) {
      const record = (await listRuns(store))[0]!;
      await seedRun(store, `run:${record.runId}`, {
        ...record,
        summary: {
          runId: record.runId,
          environmentId: "env",
          status: "timed_out",
          exitCode: null,
          durationMs: 60000,
          logPath: "run.log",
          tail: "timed out",
        },
      });
      throw new Error("Lost submission reply");
    }
    return {
      id: "env",
      state: "ready",
      metadata: { purpose: "remote-testing", pstdio_cloud_workspaces_project_id: "project" },
    } as never;
  };
  await expect(startRun(runDeps(api, store), { root })).rejects.toThrow("Lost submission reply");
  expect((await listRuns(store))[0]?.summary).toMatchObject({
    status: "timed_out",
    durationMs: 60000,
    logPath: "run.log",
    tail: "timed out",
  });
});

test("a lost accepted submission reply keeps a reused workspace claimed until the exact request finishes", async () => {
  const store = createRunStorage();
  let submissions = 0;
  const api: Api = async ({ path }) => {
    if (path.endsWith("/requests")) {
      submissions++;
      throw new Error("Accepted request reply was lost");
    }
    return {
      id: "env",
      state: "ready",
      metadata: { purpose: "remote-testing", pstdio_cloud_workspaces_project_id: "project" },
    } as never;
  };
  const recovered: string[] = [];
  const deps = {
    ...runDeps(api, store),
    recoverRun: async (runId: string) => {
      recovered.push(runId);
    },
  };
  await expect(startRun(deps, { root, environmentId: "env", keepEnvironment: true })).rejects.toThrow("reply was lost");
  const record = (await listRuns(store))[0]!;
  expect(record.summary).toBeUndefined();
  expect(record.submissionPending).toBe(true);
  expect(recovered).toEqual([record.runId]);
  expect(await activeRun(store, "env")).toBe(record.runId);
  expect(await claimEnvironment(store, "env", "competing-run")).toBe(false);
  deps.api = async ({ path }) => {
    expect(path).toBe(`/v1/workspaces/env/requests/${record.requestId}?conversationId=${record.conversationId}`);
    return {
      finalizedAt: new Date().toISOString(),
      acceptance: { execution: {} },
      outcome: { finalResponse: 'REMOTE_TEST_RESULT {"exitCode":0,"durationMs":10,"timedOut":false}' },
    } as never;
  };
  expect((await checkRun(deps, record))?.status).toBe("passed");
  expect(await activeRun(store, "env")).toBeNull();
  expect(submissions).toBe(1);
});

test.each([true, false])("an accepted run survives failure to persist acknowledgement (reused=%s)", async (reused) => {
  const store = createRunStorage();
  const commit = store.records.commit;
  store.records.commit = async (group) => {
    if (group.edits.some((edit) => "set" in edit && edit.set?.["/submissionPending"] === false))
      throw new Error("Acknowledgement write unavailable");
    return commit(group);
  };
  const api: Api = async () =>
    ({
      id: "env",
      state: "ready",
      metadata: { purpose: "remote-testing", pstdio_cloud_workspaces_project_id: "project" },
    }) as never;
  const { record } = await startRun(runDeps(api, store), { root, ...(reused ? { environmentId: "env" } : {}) });
  expect((await listRuns(store))[0]?.summary).toBeUndefined();
  expect(await activeRun(store, "env")).toBe(record.runId);
  expect(await claimEnvironment(store, "env", "competing-run")).toBe(false);
});

test("refuses to reuse a workspace still managed by the previous installation", async () => {
  const calls: string[] = [];
  const api: Api = async ({ method, path }) => {
    calls.push(`${method} ${path}`);
    return {
      id: "legacy",
      state: "ready",
      metadata: { purpose: "remote-testing", pstdio_project_id: "project" },
    } as never;
  };
  const deps = runDeps(api, createRunStorage());

  await expect(startRun(deps, { root, environmentId: "legacy" })).rejects.toThrow("Cloud Workspaces");
  expect(calls).toEqual(["GET /v1/workspaces/legacy"]);
});

test.each([true, false])("losing login during URL signing releases setup ownership (reused: %s)", async (reuse) => {
  const store = createRunStorage();
  const requests: string[] = [];
  const deps = runDeps(async ({ path }) => {
    requests.push(path);
    return {
      id: "env",
      state: path.endsWith("/cancel") ? "terminating" : "ready",
      metadata: { purpose: "remote-testing", pstdio_cloud_workspaces_project_id: "project" },
    } as never;
  }, store);
  deps.storage.signedUrl = async () => {
    throw new RunnerSignInChangedBeforeDispatch(401, "Changed account");
  };
  await expect(startRun(deps, { root, environmentId: reuse ? "env" : undefined })).rejects.toThrow("Changed account");
  expect(await activeRun(store, "env")).toBeNull();
  expect(requests.includes("/v1/workspaces/env/cancel")).toBe(!reuse);
  expect(requests.includes("/v1/workspaces/env/requests")).toBe(false);
});
