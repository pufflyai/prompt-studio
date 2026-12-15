import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HarnessExit, HarnessSession } from "pstdio-api-contracts";
import { createTestApp } from "../../../test-utils/create-test-app";
import { folderProjectInput } from "../../../test-utils/folder-project-input";
import {
  createTestHarnessRecord,
  createTestHarnessRegistry,
  testHarnessId,
} from "../../harnesses/test-harness-registry";

const FAKE_ID = testHarnessId("fake");

const pendingSession = (): HarnessSession => ({
  agentSessionId: `agent-${crypto.randomUUID()}`,
  done: new Promise<HarnessExit>(() => {}),
  stop: () => {},
});

const startSession = mock((_ctx: unknown, _input: unknown) => pendingSession());
const resumeSession = mock((_ctx: unknown, _input: unknown) => pendingSession());

const createRegistry = () =>
  createTestHarnessRegistry([
    createTestHarnessRecord("fake", {
      provider: { start: startSession, resume: resumeSession, getMessages: () => [] },
    }),
  ]);

let handle: Awaited<ReturnType<typeof createTestApp>>;
let tempRoot: string;

beforeAll(async () => {
  tempRoot = mkdtempSync(join(tmpdir(), "pstdio-api-session-queue-draining-test-"));
  handle = await createTestApp({
    databasePath: ":memory:",
    storageRoot: join(tempRoot, "storage"),
    harnessRegistry: createRegistry(),
  });
});

afterAll(async () => {
  await handle.close();
  rmSync(tempRoot, { recursive: true, force: true });
});

describe("POST /v1/sessions queue draining", () => {
  test("resumes question responses for awaiting input sessions without queueing", async () => {
    const projectRes = await handle.app.request("/v1/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(folderProjectInput({ name: "Question Response Queue Bypass Project" })),
    });
    expect(projectRes.status).toBe(201);
    const project = await projectRes.json();

    await handle.app.request("/v1/settings", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });

    const session = await handle.deps.sessionService.create({
      project_id: project.id,
      title: "Awaiting input",
      agent: FAKE_ID,
      cwd: tempRoot,
    });
    await handle.deps.sessionService.update(session.id, { agent_session_id: "agent-session-awaiting-input" });
    await handle.deps.sessionService.transitionStatus(session.id, "awaiting_input");
    resumeSession.mockClear();

    const followUpRes = await handle.app.request(`/v1/sessions/${session.id}/follow-up`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt: "answer", question_response: { answers: [["yes"]] } }),
    });

    expect(followUpRes.status).toBe(200);
    expect(await followUpRes.json()).toMatchObject({ id: session.id, status: "in_progress" });
    for (let attempt = 0; resumeSession.mock.calls.length === 0 && attempt < 50; attempt++) await Bun.sleep(10);
    expect(resumeSession).toHaveBeenCalledTimes(1);
    expect(await handle.deps.sessionQueueEntriesService.listPending()).not.toContainEqual(
      expect.objectContaining({ session_id: session.id }),
    );
  });

  test("queues additional follow-ups when the session is already queued", async () => {
    const projectRes = await handle.app.request("/v1/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(folderProjectInput({ name: "Multi-Pending Queued Project" })),
    });
    expect(projectRes.status).toBe(201);
    const project = await projectRes.json();

    const queued = await handle.deps.sessionService.createQueuedWithEntry(
      {
        project_id: project.id,
        title: "Already queued",
        agent: FAKE_ID,
        cwd: tempRoot,
        prompt: "first queued prompt",
        request_kind: "follow_up",
      },
      { emitStartedHook: false },
    );

    const followUpRes = await handle.app.request(`/v1/sessions/${queued.id}/follow-up`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt: "second queued prompt" }),
    });
    expect(followUpRes.status).toBe(200);
    const body = await followUpRes.json();
    expect(body.follow_up.status).toBe("queued");

    const entries = await handle.deps.sessionQueueEntriesService.listPendingBySession(queued.id);
    expect(entries.map((entry) => entry.prompt)).toEqual(["first queued prompt", "second queued prompt"]);
  });
});
