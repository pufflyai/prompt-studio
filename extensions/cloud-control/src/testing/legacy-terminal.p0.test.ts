import { expect, test } from "bun:test";
import type { ExtensionAutomationApi } from "@pstdio/sdk/extensions";
import { makeCommandContext } from "@pstdio/sdk/testing";
import { workQueue } from "../cloud-records";
import {
  cleanupEnvironmentCommand,
  recoverEnvironmentCleanup,
  rememberEnvironmentCleanup,
} from "./environment-cleanup";
import { activeRun, type Claim, claimEnvironment } from "./environments";
import { createRunStorage, seedRun, seedWork } from "./run-storage-fixture";
import { runSlot } from "./run-store";
import type { RunRecord, RunSummary } from "./runs";

async function fixture(status: RunSummary["status"] = "passed", seed = true) {
  const store = createRunStorage();
  const record: RunRecord = {
    runId: "old",
    environmentId: "env",
    requestId: "request",
    conversationId: "conversation",
    root: "/",
    command: "bun test",
    startedAt: new Date().toISOString(),
    timeoutSeconds: 60,
    stopAfterRun: false,
    summary: {
      runId: "old",
      environmentId: "env",
      status,
      exitCode: status === "passed" ? 0 : null,
      durationMs: 17,
      logPath: null,
      tail: "saved output",
    },
  };
  if (seed) await seedRun(store, "run:old", record);
  await seedWork(store, "environment-claims", "env", { runId: "old", until: Date.now() - 1 });
  const queued: Parameters<ExtensionAutomationApi["enqueue"]>[0][] = [];
  const requests: string[] = [];
  const ctx = makeCommandContext({
    storage: store,
    params: {},
    overrides: {
      connections: {
        request: async <T>(_id: string, input: { method: string; path: string }) => {
          requests.push(`${input.method} ${input.path}`);
          return {
            status: 200,
            headers: {},
            body: { id: "env", state: input.method === "POST" ? "terminating" : "ready" } as T,
          };
        },
      },
      automation: {
        enqueue: async (input) => {
          queued.push(input);
          return {
            id: `job-${queued.length}`,
            projectId: "project",
            commandId: "environments.cleanup-run",
            status: "queued",
            createdAt: new Date().toISOString(),
            startedAt: null,
            finishedAt: null,
            error: null,
            result: null,
          };
        },
      },
    },
  });
  return { store, record, ctx, queued, requests };
}

test.each([
  "passed",
  "failed",
  "canceled",
  "timed_out",
] as const)("recovery releases an exact expired legacy terminal claim without stopping a kept workspace (%s)", async (status) => {
  const f = await fixture(status);
  await recoverEnvironmentCleanup.run(f.ctx, {});
  expect(await activeRun(f.store, "env")).toBeNull();
  expect(await claimEnvironment(f.store, "env", "replacement")).toBe(true);
  expect(f.requests).toEqual([]);
  expect(f.queued).toEqual([]);
  expect((await runSlot(f.store, "old")).run?.summary).toEqual(f.record.summary);
});

// Immutable pre-upgrade collector 739a3aa saves these only after a finalized
// receipt and successful log persistence. Its launch-error path has no logPath.
const loggedLegacyErrors = [
  { kind: "runner marker error", error: "Runner failed", durationMs: 37 },
  { kind: "controller response without marker", error: "Controller failed", durationMs: 43 },
  { kind: "missing response outcome", error: "null", durationMs: 47 },
];

test.each(loggedLegacyErrors)("recovery releases a kept legacy finalized error with a saved log ($kind)", async ({
  error,
  durationMs,
}) => {
  const f = await fixture("error");
  const summary = { ...f.record.summary!, error, durationMs, logPath: "runs/old.log", tail: "retained error log" };
  await seedRun(f.store, "run:old", { ...f.record, summary });
  await recoverEnvironmentCleanup.run(f.ctx, {});
  expect(await activeRun(f.store, "env")).toBeNull();
  expect(await claimEnvironment(f.store, "env", "replacement")).toBe(true);
  expect(f.requests).toEqual([]);
  expect(f.queued).toEqual([]);
  expect((await runSlot(f.store, "old")).run?.summary).toEqual(summary);
});

test.each([
  "identity mismatch",
  "live setup",
  "pending admission",
  "synthetic timeout",
])("a saved log cannot bypass the legacy safety fence (%s)", async (kind) => {
  const f = await fixture("error");
  const record: RunRecord = {
    ...f.record,
    summary: { ...f.record.summary!, error: "Runner failed", logPath: "runs/old.log" },
  };
  if (kind === "identity mismatch") record.summary!.environmentId = "another-environment";
  if (kind === "live setup")
    await seedWork(f.store, "environment-claims", "env", {
      runId: "old",
      until: Date.now() - 1,
      setup: { until: Date.now() + 3600_000, stop: false, environmentId: "env" },
    });
  if (kind === "pending admission") record.submissionPending = true;
  if (kind === "synthetic timeout") record.summary!.status = "timed_out";
  await seedRun(f.store, "run:old", record);
  await recoverEnvironmentCleanup.run(f.ctx, {});
  expect(await activeRun(f.store, "env")).toBe("old");
  expect(await claimEnvironment(f.store, "env", "replacement")).toBe(false);
  expect(f.requests).toEqual([]);
  expect(f.queued).toEqual([]);
});

test.each([
  "existing stop intent",
  "stop after run",
])("legacy terminal recovery preserves cleanup (%s)", async (kind) => {
  const f = await fixture();
  if (kind === "existing stop intent")
    await rememberEnvironmentCleanup(f.store, { environmentId: "env", runId: "old", stop: true });
  else await seedRun(f.store, "run:old", { ...f.record, stopAfterRun: true });
  await recoverEnvironmentCleanup.run(f.ctx, {});
  expect(await activeRun(f.store, "env")).toBe("old");
  expect(await claimEnvironment(f.store, "env", "replacement")).toBe(false);
  expect(f.queued).toHaveLength(1);
  expect(f.queued[0]?.input.params).toEqual({ environmentId: "env", runId: "old", stop: true });
  await cleanupEnvironmentCommand.run(f.ctx, f.queued[0]!.input.params as never);
  expect(f.requests).toEqual(["GET /v1/workspaces/env", "POST /v1/workspaces/env/cancel"]);
  expect(await activeRun(f.store, "env")).toBeNull();
});

test.each([
  "live",
  "wrong run",
  "wrong environment",
  "wrong summary run",
  "wrong summary environment",
  "pending result",
  "pending admission",
  "unexpired",
  "setup",
  "error",
  "unconfirmed timeout",
])("legacy terminal recovery fences work without exact final proof (%s)", async (kind) => {
  const f = await fixture("passed", false);
  const record: RunRecord = { ...f.record, summary: { ...f.record.summary! } };
  const claim: Claim = { runId: "old", until: Date.now() - 1 };
  if (kind === "live") delete record.summary;
  if (kind === "wrong run") record.runId = "different";
  if (kind === "wrong environment") record.environmentId = "different";
  if (kind === "wrong summary run") record.summary!.runId = "different";
  if (kind === "wrong summary environment") record.summary!.environmentId = "different";
  if (kind === "pending result") record.pendingResult = { id: "checkpoint", summary: record.summary!, release: false };
  if (kind === "pending admission") record.submissionPending = true;
  if (kind === "unexpired") claim.until = Date.now() + 3600_000;
  if (kind === "setup") claim.setup = { until: Date.now() + 3600_000, stop: false, environmentId: "env" };
  if (kind === "error") record.summary!.status = "error";
  if (kind === "unconfirmed timeout") {
    record.summary!.status = "timed_out";
    record.summary!.error = "No final receipt";
  }
  await seedRun(f.store, "run:old", record);
  await seedWork(f.store, "environment-claims", "env", claim);
  // Inspect the legacy reconciliation through the public sweep, while keeping
  // existing collector/checkpoint recovery from advancing unrelated work.
  f.ctx.automation.enqueue = async () => {
    throw new Error("No admission in this fence fixture");
  };
  await recoverEnvironmentCleanup.run(f.ctx, {});
  expect(await activeRun(f.store, "env")).toBe("old");
  expect(await claimEnvironment(f.store, "env", "replacement")).toBe(false);
  expect(f.requests).toEqual([]);
});

test.each([
  "passed",
  "error",
] as const)("legacy terminal release preserves a replaced live setup (%s)", async (status) => {
  const f = await fixture(status);
  if (status === "error")
    await seedRun(f.store, "run:old", {
      ...f.record,
      summary: { ...f.record.summary!, error: "Runner failed", logPath: "runs/old.log" },
    });
  const commit = f.store.records.commit;
  let raced = false;
  const replacement: Claim = {
    runId: "old",
    until: Number.MAX_SAFE_INTEGER,
    setup: { until: Date.now() + 3600_000, stop: false, environmentId: "env" },
  };
  f.store.records.commit = async (group) => {
    if (
      !raced &&
      group.edits.some((edit) => edit.kind === "environment-claims" && "replace" in edit && edit.replace.released)
    ) {
      raced = true;
      await seedWork(f.store, "environment-claims", "env", replacement);
    }
    return commit(group);
  };
  await recoverEnvironmentCleanup.run(f.ctx, {});
  expect(raced).toBe(true);
  expect(await workQueue<Claim>(f.store, "environment-claims").lookup("env")).toEqual(replacement);
  expect(await claimEnvironment(f.store, "env", "replacement")).toBe(false);
  expect(f.requests).toEqual([]);
  expect(f.queued).toEqual([]);
});
