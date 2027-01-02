import { afterAll, afterEach, beforeAll, expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTestApp } from "../../../test-utils/create-test-app";
import { expectRejection } from "../../../test-utils/expect-rejection";
import { createSessionsApi } from "./sessions";

let handle: Awaited<ReturnType<typeof createTestApp>>;
let root: string;
beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "session-query-"));
  handle = await createTestApp({ databasePath: ":memory:", storageRoot: join(root, "storage") });
});
afterAll(async () => {
  await handle.close();
  rmSync(root, { recursive: true, force: true });
});

test("session readers expose harness and usage through an explicit public mapping", async () => {
  const project = await handle.deps.projectService.create({ name: "session readers" });
  const workspace = await handle.deps.workspaceService.createStandalone({ project_id: project.id });
  const row = await handle.deps.sessionService.create({
    project_id: project.id,
    title: "mapped",
    agent: "claude-code",
  });
  await handle.deps.workspaceSessionService.link(workspace.id, row.id);
  await handle.deps.sessionService.update(row.id, {
    usage_json: { input_tokens: 10, output_tokens: 5, cache_read_tokens: 0, cache_write_tokens: 2 },
  });
  const api = createSessionsApi(handle.deps, { projectId: project.id, project: { ...project, shorthand: "P" } });
  const page = await api.query({ workspaceId: workspace.workspace_shorthand });
  expect(page.items).toHaveLength(1);
  expect(page.items[0]).toMatchObject({
    id: row.id,
    agent: "claude-code",
    workspace_id: workspace.id,
    workspaceId: workspace.id,
    createdAt: row.created_at,
    originalSessionId: null,
    cwd: null,
    lastSelectedModel: null,
    lastRequestStarted: row.last_request_started,
    lastRequestEnded: null,
    usage: { input_tokens: 10, output_tokens: 5, cache_read_tokens: 0, cache_write_tokens: 2 },
  });
  expect(page.items[0].usage).toMatchObject({
    inputTokens: 10,
    outputTokens: 5,
    cacheReadTokens: 0,
    cacheWriteTokens: 2,
  });
  expect(await api.get(row.id)).toEqual({
    ...page.items[0],
    projectId: project.id,
    agentSessionId: null,
    sessionFileId: null,
    params: null,
    lastExit: null,
    last_exit: null,
  });
  expect(page.items[0]).not.toHaveProperty("project_id");
  expect(page.items[0]).not.toHaveProperty("session_file_id");
  const foreign = await handle.deps.projectService.create({ name: "foreign" });
  const foreignWorkspace = await handle.deps.workspaceService.createStandalone({ project_id: foreign.id });
  await expectRejection(api.query({ workspaceId: foreignWorkspace.id })).toThrow("Workspace not found");
  const controller = new AbortController();
  controller.abort();
  await expectRejection(
    createSessionsApi(handle.deps, {
      projectId: project.id,
      project: { ...project, shorthand: "P" },
      signal: controller.signal,
    }).query(),
  ).toThrow();
});

import type { HarnessStartInput } from "pst-api-contracts";
import { createTestHarnessRecord, createTestHarnessRegistry } from "../../harnesses/test-harness-registry";
import {
  cleanupSessionAttachmentTestRoots,
  createIsolatedApp,
  createProject,
  FAKE_ID,
  waitForCompleted,
} from "../../sessions/endpoints/session-attachments.test-utils";

afterEach(cleanupSessionAttachmentTestRoots);

test("extensions can create and open a session before sending its first message", async () => {
  const isolated = await createIsolatedApp();
  try {
    let startedHooks = 0;
    let resumedHooks = 0;
    const emitStarted = isolated.deps.sessionService.emitStartedHook;
    const emitResumed = isolated.deps.sessionService.emitResumedHook;
    isolated.deps.sessionService.emitStartedHook = (session) => {
      startedHooks++;
      emitStarted(session);
    };
    isolated.deps.sessionService.emitResumedHook = (session) => {
      resumedHooks++;
      emitResumed(session);
    };
    const project = await createProject(isolated.app, "Extension connection");
    const api = createSessionsApi(isolated.deps, {
      projectId: project.id,
      project: { id: project.id, name: "Extension connection", shorthand: "EC" },
    });
    const session = await api.create({ title: "Connect", harness: { harnessId: FAKE_ID } });
    expect(await api.get(session.id)).toMatchObject({
      status: "completed",
      last_request_started: null,
      last_request_ended: null,
    });
    expect(isolated.harness.start).not.toHaveBeenCalled();
    expect(startedHooks).toBe(0);
    expect(resumedHooks).toBe(0);
    expect(await isolated.deps.workspaceSessionService.getWorkspaceBySessionId(session.id)).not.toBeNull();
    await api.followup({ sessionId: session.id, prompt: "Hello from extension" });
    await waitForCompleted(isolated, session.id);
    expect(isolated.harness.start).toHaveBeenCalledTimes(1);
    expect(isolated.harness.start.mock.calls[0]?.[1]).toMatchObject({ prompt: "Hello from extension" });
    expect(isolated.harness.resume).not.toHaveBeenCalled();
    expect(startedHooks).toBe(1);
    expect(resumedHooks).toBe(0);
  } finally {
    await isolated.close();
  }
});

const observeSessionRun = (isolated: Awaited<ReturnType<typeof createTestApp>>, sessionId: string) => {
  const completion = Promise.withResolvers<string>();
  let started = false;
  const unsubscribe = isolated.eventBus.subscribe((event) => {
    if (event.table !== "sessions" || event.op !== "set") return;
    const session = event.data as { id: string; status: string };
    if (session.id !== sessionId) return;
    if (session.status === "in_progress") started = true;
    if (session.status === "completed" && started) completion.resolve(session.status);
    if (["failed", "cancelled", "disconnected"].includes(session.status)) completion.resolve(session.status);
  });
  return { completion: completion.promise, unsubscribe };
};

{
  test(`the first extension message keeps its chosen parameters and model`, async () => {
    const starts: HarnessStartInput[] = [];
    const record = createTestHarnessRecord("configured", {
      provider: {
        params: { safe: { type: "boolean", required: true } },
        listModels: () => [{ id: "chosen-model" }],
        start: (_ctx, input) => {
          starts.push(input);
          return { agentSessionId: "configured-first", done: Promise.resolve({ status: "completed" }), stop: () => {} };
        },
      },
    });
    const isolated = await createTestApp({ harnessRegistry: createTestHarnessRegistry([record]) });
    let unsubscribe: (() => void) | undefined;
    try {
      const project = await createProject(isolated.app, "Configured idle session");
      const api = createSessionsApi(isolated.deps, {
        projectId: project.id,
        project: { id: project.id, name: "Configured idle session", shorthand: "CI" },
      });
      const session = await api.create({
        title: "Connect with parameters",
        harness: { harnessId: record.id, model: "chosen-model", params: { safe: true } },
      });

      // Selected-model writes can publish the idle completed row before this run starts.
      const observed = observeSessionRun(isolated, session.id);
      unsubscribe = observed.unsubscribe;
      await api.followup({ sessionId: session.id, prompt: "First configured message" });

      expect(await observed.completion).toBe("completed");
      expect(await api.get(session.id)).toMatchObject({ status: "completed" });
      expect(starts).toHaveLength(1);
      expect(starts[0]).toMatchObject({
        prompt: "First configured message",
        model: "chosen-model",
        params: { safe: true },
      });
    } finally {
      unsubscribe?.();
      await isolated.close();
    }
  });
}

test.each(["complete", "stop"])("an accepted extension start survives caller abort until %s", async (action) => {
  const controller = new AbortController();
  const exit = Promise.withResolvers<{ status: "completed" | "cancelled" }>();
  const prompts: string[] = [];
  let stops = 0;
  const record = createTestHarnessRecord("durable", {
    provider: {
      cwdRequirement: "optional",
      start: (_ctx, input) => {
        prompts.push(input.prompt);
        return {
          agentSessionId: "durable-run",
          done: exit.promise,
          stop: () => {
            stops++;
            exit.resolve({ status: "cancelled" });
          },
        };
      },
    },
  });
  const app = await createTestApp({ harnessRegistry: createTestHarnessRegistry([record]) });
  const queue = app.deps.sessionQueueEntriesService;
  const remove = queue.remove;
  const installed = Promise.withResolvers<void>();
  const retirement = spyOn(queue, "remove").mockImplementationOnce(async (position) => {
    const result = await remove(position);
    installed.resolve();
    return result;
  });
  try {
    const project = await createProject(app.app, "Extension start");
    const scope = { projectId: project.id, project: { ...project, name: "Extension start", shorthand: "ES" } };
    const caller = createSessionsApi(app.deps, { ...scope, signal: controller.signal });
    const observer = createSessionsApi(app.deps, scope);
    const { id } = await caller.create({ title: "Work", prompt: "Run once", harness: { harnessId: record.id } });
    await installed.promise;
    controller.abort();
    expect(await observer.get(id)).toMatchObject({ status: "in_progress" });
    expect(stops).toBe(0);
    if (action === "stop") {
      await observer.stop(id);
      expect(await observer.get(id)).toMatchObject({ status: "cancelled", lastExit: { cause: "user_stop" } });
      expect(stops).toBe(1);
    } else {
      exit.resolve({ status: "completed" });
      await waitForCompleted(app, id);
    }
    expect(prompts).toEqual(["Run once"]);
  } finally {
    exit.resolve({ status: "completed" });
    retirement.mockRestore();
    await app.close();
  }
});
