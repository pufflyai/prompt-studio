import { expect, test } from "bun:test";
import type { ExtensionAutomationApi, ExtensionConnectionsApi } from "@pstdio/sdk/extensions";
import { makeCommandContext } from "@pstdio/sdk/testing";
import { workQueue } from "../cloud-records";
import { PocketCoderError } from "./connection";
import {
  cleanupEnvironmentCommand,
  cleanupRunEnvironment,
  enqueueEnvironmentCleanup,
  recoverEnvironmentCleanup,
  rememberEnvironmentCleanup,
  resumeEnvironmentCleanups,
} from "./environment-cleanup";
import { activeRun, claimEnvironment, releaseEnvironment } from "./environments";
import { unfinishedRuns } from "./run-recovery";
import { createRunStorage, seedRun, seedWork } from "./run-storage-fixture";
import { runSlot } from "./run-store";

test.each(["network", "server"])("failed-launch cleanup recovers a temporary stop failure (%s)", async (failure) => {
  const store = createRunStorage();
  await claimEnvironment(store, "env", "owner");
  let attempts = 0;
  const result = await cleanupRunEnvironment(
    {
      store,
      api: async (input) => {
        if (input.method !== "POST") return { id: "env", state: "ready" } as never;
        expect(await activeRun(store, "env")).toBe("owner");
        if (++attempts === 1) {
          if (failure === "network") throw new Error("Connection reset");
          throw new PocketCoderError(503, "Temporarily unavailable");
        }
        return { state: "terminating" } as never;
      },
    },
    { environmentId: "env", runId: "owner", stop: true },
  );
  expect(result).toEqual({ stopped: true });
  expect(attempts).toBe(2);
  expect(await activeRun(store, "env")).toBeNull();
});

test("a failed-launch cleanup retry preserves a newer environment owner", async () => {
  const store = createRunStorage();
  await claimEnvironment(store, "env", "owner");
  let stops = 0;
  const result = await cleanupRunEnvironment(
    {
      store,
      api: async (input) => {
        if (input.method !== "POST") return { id: "env", state: "ready" } as never;
        stops++;
        await releaseEnvironment(store, "env", "owner");
        expect(await claimEnvironment(store, "env", "new-owner")).toBe(true);
        throw new PocketCoderError(503, "Temporary failure");
      },
    },
    { environmentId: "env", runId: "owner", stop: true },
  );
  expect(result).toEqual({ stopped: false });
  expect(stops).toBe(1);
  expect(await activeRun(store, "env")).toBe("new-owner");
});

type Job = NonNullable<Awaited<ReturnType<ExtensionAutomationApi["get"]>>>;
async function recoveryFixture() {
  const store = createRunStorage();
  await claimEnvironment(store, "env", "owner");
  const jobs = new Map<string, Job>();
  const queued: Parameters<ExtensionAutomationApi["enqueue"]>[0][] = [];
  const keys = new Map<string, string>();
  let stops = 0;
  let state = "ready";
  const request: ExtensionConnectionsApi["request"] = async <T>(
    _id: string,
    input: Parameters<ExtensionConnectionsApi["request"]>[1],
  ) => {
    if (input.method === "POST") {
      stops++;
      state = "canceled";
    }
    return { status: 200, headers: {}, body: { id: "env", state } as T };
  };
  const ctx = makeCommandContext({
    storage: store,
    params: {},
    overrides: {
      extensionId: "pstdio.cloud-control",
      connections: { request },
      settings: { all: async () => ({ templateVersion: "1", storageBucket: "fixture", signerAccount: "fixture" }) },
      automation: {
        get: async (id) => jobs.get(id),
        enqueue: async (input) => {
          queued.push(input);
          const replay = keys.get(input.key);
          if (replay) return jobs.get(replay)!;
          const id = `job-${jobs.size}`;
          const job: Job = {
            id,
            projectId: "project",
            commandId: "environments.cleanup-run",
            status: "queued",
            createdAt: new Date().toISOString(),
            startedAt: null,
            finishedAt: null,
            error: null,
            result: null,
          };
          jobs.set(id, job);
          keys.set(input.key, id);
          return job;
        },
      },
    },
  });
  return { ctx, store, jobs, queued, stops: () => stops };
}

test("recovery resumes interrupted failed-launch cleanup without a saved run", async () => {
  const f = await recoveryFixture();
  const input = { environmentId: "env", runId: "owner", stop: true };
  await enqueueEnvironmentCleanup(f.ctx, input);
  f.jobs.get("job-0")!.status = "failed";
  f.jobs.get("job-0")!.error = { code: "host_restarted", message: "Host restarted", retryable: true };
  await resumeEnvironmentCleanups(f.ctx);
  expect(f.jobs.size).toBe(2);
  expect(f.queued.at(-1)!.input.params).toEqual(input);
  const admissions = f.queued.length;
  await resumeEnvironmentCleanups(f.ctx);
  expect(f.queued).toHaveLength(admissions);
  await cleanupEnvironmentCommand.run(f.ctx, input);
  expect(f.stops()).toBe(1);
  expect(await activeRun(f.store, "env")).toBeNull();
  f.jobs.get("job-1")!.status = "succeeded";
  await resumeEnvironmentCleanups(f.ctx);
  expect(f.queued).toHaveLength(admissions);
});

test("durable cleanup reconciles after a non-retryable host failure and retains its error", async () => {
  const f = await recoveryFixture();
  await enqueueEnvironmentCleanup(f.ctx, { environmentId: "env", runId: "owner", stop: true });
  f.jobs.get("job-0")!.status = "failed";
  f.jobs.get("job-0")!.error = { code: "command_failed", message: "Sign in again", retryable: false };
  await resumeEnvironmentCleanups(f.ctx);
  expect(f.jobs.size).toBe(2);
  expect(f.jobs.get("job-0")!.error).toMatchObject({ code: "command_failed", retryable: false });
  expect(f.jobs.get("job-1")!.status).toBe("queued");
  const admissions = f.queued.length;
  await resumeEnvironmentCleanups(f.ctx);
  expect(f.queued).toHaveLength(admissions);
  expect(f.stops()).toBe(0);
});

test("cleanup releases ownership when a same-owner record changes during release", async () => {
  const store = createRunStorage();
  await claimEnvironment(store, "env", "owner");
  let first = true;
  const racing = {
    ...store,
    records: {
      ...store.records,
      commit: async (group: Parameters<typeof store.records.commit>[0]) => {
        if (
          first &&
          group.edits.some((edit) => edit.kind === "environment-claims" && "replace" in edit && edit.replace.released)
        ) {
          first = false;
          const claims = workQueue<{ runId: string; until: number }>(store, "environment-claims");
          const current = await claims.open("env");
          if (!current) throw new Error("Expected an owned claim");
          await claims.revise(current, { ...current.value, until: Date.now() + 120000 });
        }
        return store.records.commit(group);
      },
    },
  };
  let stops = 0;
  expect(
    await cleanupRunEnvironment(
      {
        store: racing,
        api: async (input) => {
          if (input.method !== "POST") return { id: "env", state: "ready" } as never;
          stops++;
          return { state: "terminating" } as never;
        },
      },
      { environmentId: "env", runId: "owner", stop: true },
    ),
  ).toEqual({ stopped: true });
  expect(stops).toBe(1);
  expect(await activeRun(store, "env")).toBeNull();
});

test("canceled setup queues cleanup before reading its canceled host storage", async () => {
  const f = await recoveryFixture();
  const parent = new AbortController();
  const scoped = {
    ...f.store,
    records: {
      ...f.store.records,
      get: async (id: string) => {
        parent.signal.throwIfAborted();
        return f.store.records.get(id);
      },
    },
  };
  const canceled = makeCommandContext({
    storage: scoped,
    params: {},
    overrides: {
      signal: parent.signal,
      automation: f.ctx.automation,
    },
  });
  parent.abort();
  await enqueueEnvironmentCleanup(canceled, { environmentId: "env", runId: "owner", stop: true });
  expect(f.queued).toHaveLength(1);
  await cleanupEnvironmentCommand.run(f.ctx, { environmentId: "env", runId: "owner", stop: true });
  expect(f.stops()).toBe(1);
  expect(await activeRun(f.store, "env")).toBeNull();
});

test("recovery resumes a saved timeout's independent workspace cleanup", async () => {
  const f = await recoveryFixture();
  const input = { environmentId: "env", runId: "owner", stop: true };
  await rememberEnvironmentCleanup(f.store, input);
  await seedRun(f.store, "run:owner", {
    runId: "owner",
    environmentId: "env",
    requestId: "request",
    conversationId: "conversation",
    root: "/",
    command: "bun test",
    startedAt: "2026-01-01T00:00:00Z",
    timeoutSeconds: 60,
    stopAfterRun: true,
    summary: {
      runId: "owner",
      environmentId: "env",
      status: "timed_out",
      exitCode: null,
      durationMs: 1000,
      logPath: null,
      tail: "",
    },
  });
  await resumeEnvironmentCleanups(f.ctx);
  expect(f.queued).toHaveLength(1);
  expect(f.queued[0]?.input.params).toEqual(input);
  expect(await activeRun(f.store, "env")).toBe("owner");
  await cleanupEnvironmentCommand.run(f.ctx, input);
  expect(f.stops()).toBe(1);
  expect(await activeRun(f.store, "env")).toBeNull();
  expect((await runSlot(f.store, "owner")).run).toMatchObject({ summary: { status: "timed_out" } });
});

test("an expired setup claim is recoverable without a run or cleanup record", async () => {
  const f = await recoveryFixture();
  await seedWork(f.store, "environment-claims", "env", {
    runId: "owner",
    setup: { until: Date.now() - 1, stop: false, environmentId: "env" },
  });
  await recoverEnvironmentCleanup.run(f.ctx, {});
  expect(f.queued).toHaveLength(1);
  expect(f.queued[0]?.input.params).toEqual({ environmentId: "env", runId: "owner", stop: false });
  expect(await activeRun(f.store, "env")).toBe("owner");
  await cleanupEnvironmentCommand.run(f.ctx, { environmentId: "env", runId: "owner", stop: false });
  expect(f.stops()).toBe(0);
  expect(await activeRun(f.store, "env")).toBeNull();
});

test("a record-backed claim recovers collection after acknowledgement but before collector admission", async () => {
  const f = await recoveryFixture();
  await seedRun(f.store, "run:owner", {
    runId: "owner",
    environmentId: "env",
    requestId: "request",
    conversationId: "conversation",
    root: "/",
    command: "bun test",
    startedAt: new Date().toISOString(),
    timeoutSeconds: 60,
    stopAfterRun: false,
    submissionPending: false,
  });
  await recoverEnvironmentCleanup.run(f.ctx, {});
  expect(f.queued).toHaveLength(1);
  expect(f.queued[0]?.command).toMatchObject({ id: "runs.collect" });
  expect(f.queued[0]?.input.params).toEqual({ runId: "owner" });
  expect(await activeRun(f.store, "env")).toBe("owner");
  expect(f.stops()).toBe(0);
});

test("an unfinished durable run recovers after terminal-proof release but before summary persistence", async () => {
  const f = await recoveryFixture();
  await releaseEnvironment(f.store, "env", "owner");
  await seedRun(f.store, "run:owner", {
    runId: "owner",
    environmentId: "env",
    requestId: "request",
    conversationId: "conversation",
    root: "/",
    command: "bun test",
    startedAt: new Date().toISOString(),
    timeoutSeconds: 60,
    stopAfterRun: false,
    submissionPending: false,
  });
  await recoverEnvironmentCleanup.run(f.ctx, {});
  expect(f.queued).toHaveLength(1);
  expect(f.queued[0]?.command).toMatchObject({ id: "runs.collect" });
  expect(f.queued[0]?.input.params).toEqual({ runId: "owner" });
  expect(f.stops()).toBe(0);
});

test("unfinished-run recovery visits later pages while completed summaries change the owner revision", async () => {
  const f = await recoveryFixture();
  await releaseEnvironment(f.store, "env", "owner");
  for (let index = 0; index < 101; index++) {
    const runId = `run-${String(index).padStart(3, "0")}`;
    await seedRun(f.store, `run:${runId}`, {
      runId,
      environmentId: "env",
      requestId: `request-${index}`,
      conversationId: "conversation",
      root: "/",
      command: "bun test",
      startedAt: new Date().toISOString(),
      timeoutSeconds: 60,
      stopAfterRun: false,
      submissionPending: false,
    });
  }
  const visited = new Set<string>();
  for await (const record of unfinishedRuns(f.store)) {
    visited.add(record.runId);
    await seedRun(f.store, `run:${record.runId}`, { ...record, summary: { status: "passed" } });
  }
  expect(visited.size).toBe(101);
  expect(f.stops()).toBe(0);
});

test("unfinished recovery leaves a record owned by its matching setup claim alone", async () => {
  const f = await recoveryFixture();
  await seedWork(f.store, "environment-claims", "env", {
    runId: "owner",
    setup: { environmentId: "env", until: Date.now() + 60000, stop: false },
  });
  await seedRun(f.store, "run:owner", {
    runId: "owner",
    environmentId: "env",
    requestId: "request",
    conversationId: "conversation",
    root: "/",
    command: "bun test",
    startedAt: new Date().toISOString(),
    timeoutSeconds: 60,
    stopAfterRun: false,
    submissionPending: true,
  });
  await recoverEnvironmentCleanup.run(f.ctx, {});
  expect(f.queued).toHaveLength(0);
  expect(await activeRun(f.store, "env")).toBe("owner");
});

test("an expired legacy orphan stays owned until its owned workspace is stopped", async () => {
  const f = await recoveryFixture();
  await seedWork(f.store, "environment-claims", "env", { runId: "owner", until: Date.now() - 1 });
  let state = "ready";
  let stops = 0;
  f.ctx.connections.request = async <T>(_id: string, input: Parameters<ExtensionConnectionsApi["request"]>[1]) => {
    const owned = {
      id: "env",
      state,
      metadata: {
        purpose: "remote-testing",
        pstdio_cloud_workspaces_project_id: f.ctx.projectId,
      },
    };
    if (input.path.startsWith("/v1/workspaces?"))
      return {
        status: 200,
        headers: {},
        body: {
          items: [
            owned,
            {
              ...owned,
              id: "foreign",
              metadata: { ...owned.metadata, pstdio_cloud_workspaces_project_id: "another-project" },
            },
          ],
          next_cursor: null,
        } as T,
      };
    if (input.method === "POST") {
      stops++;
      state = "canceled";
    }
    return { status: 200, headers: {}, body: { ...owned, state } as T };
  };
  await recoverEnvironmentCleanup.run(f.ctx, {});
  expect(f.queued).toHaveLength(1);
  expect(f.queued[0]?.command).toMatchObject({ id: "environments.cleanup-run" });
  expect(await activeRun(f.store, "env")).toBe("owner");
  await cleanupEnvironmentCommand.run(f.ctx, f.queued[0]!.input.params as never);
  expect(stops).toBe(1);
  expect(await activeRun(f.store, "env")).toBeNull();
});

test("cleanup recovers a non-retryable release failure without repeating an accepted stop", async () => {
  const f = await recoveryFixture();
  const input = { environmentId: "env", runId: "owner", stop: true };
  let state = "ready";
  let stops = 0;
  f.ctx.connections.request = async <T>(_id: string, request: Parameters<ExtensionConnectionsApi["request"]>[1]) => {
    if (request.method === "POST") {
      stops++;
      state = "canceled";
    }
    return { status: 200, headers: {}, body: { id: "env", state } as T };
  };
  const commit = f.store.records.commit;
  let unavailable = true;
  f.store.records.commit = async (group) => {
    if (
      unavailable &&
      group.edits.some((edit) => edit.kind === "environment-claims" && "replace" in edit && edit.replace.released)
    )
      throw new Error("Release storage unavailable");
    return commit(group);
  };
  await enqueueEnvironmentCleanup(f.ctx, input);
  await expect(cleanupEnvironmentCommand.run(f.ctx, input)).rejects.toThrow("Release storage unavailable");
  f.jobs.get("job-0")!.status = "failed";
  f.jobs.get("job-0")!.error = { code: "command_failed", message: "Release storage unavailable", retryable: false };
  unavailable = false;
  await recoverEnvironmentCleanup.run(f.ctx, {});
  expect(f.jobs.size).toBe(2);
  await cleanupEnvironmentCommand.run(f.ctx, input);
  expect(stops).toBe(1);
  expect(await activeRun(f.store, "env")).toBeNull();
});

test.each([
  "before lookup",
  "during lookup",
])("legacy cleanup hands a newly visible run back to collection (%s)", async (visible) => {
  const f = await recoveryFixture();
  await seedWork(f.store, "environment-claims", "env", {
    runId: "owner",
    until: Number.MAX_SAFE_INTEGER,
    legacy: { environmentId: "env" },
  });
  const reveal = () =>
    seedRun(f.store, "run:owner", {
      runId: "owner",
      environmentId: "env",
      requestId: "request",
      conversationId: "conversation",
      root: "/",
      command: "bun test",
      startedAt: new Date().toISOString(),
      timeoutSeconds: 60,
      stopAfterRun: false,
      submissionPending: false,
    });
  if (visible === "before lookup") await reveal();
  let stops = 0;
  f.ctx.connections.request = async <T>(_id: string, request: Parameters<ExtensionConnectionsApi["request"]>[1]) => {
    if (request.method === "POST") stops++;
    else await reveal();
    return { status: 200, headers: {}, body: { id: "env", state: "ready" } as T };
  };
  await cleanupEnvironmentCommand.run(f.ctx, { environmentId: "env", runId: "owner", stop: true, orphan: true });
  expect(stops).toBe(0);
  expect(await workQueue(f.store, "environment-claims").lookup("env")).toEqual({
    runId: "owner",
    until: Number.MAX_SAFE_INTEGER,
  });
  expect(await claimEnvironment(f.store, "env", "competitor")).toBe(false);
});
