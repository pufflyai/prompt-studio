import { expect, spyOn } from "bun:test";
import { createDeviceCommandExecutor } from "../../../services/relay/device-command-executor";
import { expectRejection } from "../../../test-utils/expect-rejection";
import { testWithApp } from "../../../test-utils/test-with-app";
import {
  createTestHarnessRecord,
  createTestHarnessRegistry,
  testHarnessId,
} from "../../harnesses/test-harness-registry";
import { testRemoteSession } from "../../sessions/remote-session.fixture";
import { inertSessionChannelHooks } from "../../sessions/session-store.test-utils";
import { createSessionsApi } from "./sessions";

testWithApp(
  "scoped remote conversation and resource reads preserve the personal workspace without a local execution link",
  async (open) => {
    const handle = await open();
    const restore: Array<() => void> = [];
    try {
      const project = await handle.deps.projectService.create({ name: "Remote workspace" });
      const base = await handle.deps.sessionService.create({
        project_id: project.id,
        title: "Local seed",
        agent: "test.agent",
      });
      const remote = {
        ...base,
        id: "remote-workspace-session",
        workspace_id: "remote-workspace",
        device: { ownerId: "owner", id: "laptop", name: "Laptop" },
        approval_requests: [],
      };
      const personal = spyOn(handle.deps.personalHistoryService, "getSession").mockImplementation(
        async (id, projectId) =>
          id === remote.id && (projectId === undefined || projectId === project.id) ? remote : null,
      );
      const messages = spyOn(handle.deps.personalHistoryService, "messages").mockResolvedValue([]);
      const queue = spyOn(handle.deps.personalHistoryService, "queuedMessages").mockResolvedValue({
        messages: [],
        queue: {
          requests: [],
          activeRunStartedAt: null,
          steeringAvailable: false,
          steeringUnavailableReason: null,
          readOnly: true,
        },
      });
      restore.push(
        () => personal.mockRestore(),
        () => messages.mockRestore(),
        () => queue.mockRestore(),
      );
      const api = createSessionsApi(handle.deps, { projectId: project.id, project: { ...project, shorthand: "RW" } });
      expect(await handle.deps.sessionService.get(remote.id)).toBeNull();
      expect(await handle.deps.workspaceSessionService.getWorkspaceBySessionId(remote.id)).toBeNull();
      expect((await api.get(remote.id))?.workspaceId).toBe("remote-workspace");
      expect((await api.getConversation(remote.id)).session.workspaceId).toBe("remote-workspace");
      const foreign = await handle.deps.projectService.create({ name: "Foreign project" });
      const other = createSessionsApi(handle.deps, { projectId: foreign.id, project: { ...foreign, shorthand: "FP" } });
      expect(await other.get(remote.id)).toBeNull();
      await expectRejection(other.getConversation(remote.id)).toThrow("Session not found");
      expect(await handle.deps.sessionService.get(remote.id)).toBeNull();
    } finally {
      for (const undo of restore) undo();
      await handle.close();
    }
  },
);

testWithApp("public title search combines local results with scoped remote query pages", async (open) => {
  const handle = await open();
  let restore = () => {};
  try {
    const project = await handle.deps.projectService.create({ name: "Search history" });
    const local = await handle.deps.sessionService.create({
      project_id: project.id,
      title: "LOCAL needle",
      agent: "test.agent",
    });
    await handle.deps.sessionService.create({ project_id: project.id, title: "Unrelated local", agent: "test.agent" });
    const remote = {
      ...local,
      id: "remote-match",
      title: "Remote Needle",
      workspace_id: null,
      device: { ownerId: "owner", id: "laptop", name: "Laptop" },
      approval_requests: [],
    };
    // The personal history service owns filtering/pagination. Exercise its scoped
    // query boundary, rather than the retired whole-history list fixture.
    const personal = spyOn(handle.deps.personalHistoryService, "querySessions").mockImplementation(
      async (projectId, query = {}) => {
        expect(projectId).toBe(project.id);
        expect(query.search).toBe("needle");
        expect(query.limit).toBe(1);
        return { rows: query.cursor ? [] : [remote], nextCursor: null };
      },
    );
    restore = () => personal.mockRestore();
    const api = createSessionsApi(handle.deps, { projectId: project.id, project: { ...project, shorthand: "SH" } });
    const first = await api.query({ search: "needle", limit: 1 });
    const next = await api.query({ search: "needle", limit: 1, cursor: first.nextCursor! });
    expect([...first.items, ...next.items].map((row) => row.id).sort()).toEqual([local.id, "remote-match"].sort());
    expect(next.nextCursor).toBeNull();
  } finally {
    restore();
    await handle.close();
  }
});

testWithApp("remote creation preserves the device's actionable rejection", async (open) => {
  const handle = await open();
  const send = spyOn(handle.deps.accountService, "sendDeviceCommand").mockResolvedValue({
    status: 400,
    body: { error: "Sign in to the harness on Laptop before starting." },
  });
  try {
    const project = await handle.deps.projectService.create({ name: "Remote rejection" });
    const api = createSessionsApi(handle.deps, { projectId: project.id, project: { ...project, shorthand: "RR" } });
    await expectRejection(api.create({ title: "Run", prompt: "Hello", deviceId: "laptop" })).toThrow(
      "Sign in to the harness on Laptop before starting.",
    );
    expect(send).toHaveBeenCalledTimes(1);
  } finally {
    send.mockRestore();
    await handle.close();
  }
});

testRemoteSession(
  "public session controls relay online-owner queue, question, approval, follow-up and stop without local execution",
  async ({ source: reader, target: source }) => {
    const restore: Array<() => void> = [];
    try {
      const project = await source.deps.projectService.create({ name: "Remote owner" });
      await reader.deps.projectService.create({ id: project.id, name: project.name });
      const session = await source.deps.sessionService.create({
        project_id: project.id,
        title: "Remote",
        agent: testHarnessId("remote"),
      });
      const device = { id: "laptop", name: "Laptop", ownerId: "owner" };
      const personal = spyOn(reader.deps.personalHistoryService, "getSession").mockImplementation(
        async (id, projectId) =>
          id === session.id && (!projectId || projectId === project.id)
            ? { ...session, workspace_id: null, device, approval_requests: [] }
            : null,
      );
      restore.push(() => personal.mockRestore());
      const execute = createDeviceCommandExecutor(source.deps, project.id);
      const sent: string[] = [];
      const send = spyOn(reader.deps.accountService, "sendDeviceCommand").mockImplementation(
        async (projectId, deviceId, command, signal) => {
          expect([projectId, deviceId]).toEqual([project.id, device.id]);
          sent.push(command.type);
          return execute(JSON.parse(JSON.stringify(command)), { signal });
        },
      );
      restore.push(() => send.mockRestore());
      const api = createSessionsApi(reader.deps, { projectId: project.id, project: { ...project, shorthand: "RO" } });
      const entry = source.deps.sessionService.store.create(session.id, inertSessionChannelHooks);
      const answers: unknown[] = [];
      let stops = 0;
      source.deps.sessionService.store.setSession(session.id, {
        done: new Promise(() => {}),
        stop: () => {
          stops++;
        },
        replyQuestion: async (answer) => {
          answers.push(answer);
        },
      });
      await api.followup({ sessionId: session.id, questionResponse: { callId: "question", answers: [["Blue"]] } });
      expect(answers).toEqual([{ callId: "question", answers: [["Blue"]] }]);
      const approval = entry.approvalService.requestApproval({
        id: "approval",
        toolName: "write",
        toolUseId: "write",
        toolInput: {},
      });
      await api.approve(session.id, { id: "approval", decision: "deny" });
      expect(await approval).toMatchObject({ decision: "deny" });
      await source.deps.sessionService.insertEntryForActive({
        id: session.id,
        prompt: "Queued",
        request_kind: "follow_up",
      });
      const queued = (await api.getQueuedFollowUps(session.id)).requests[0];
      expect((await api.getQueuedMessages(session.id)).queue?.requests[0].prompt).toBe("Queued");
      const updated = await api.updateQueuedFollowUp(session.id, queued.queuePosition, {
        prompt: "Edited",
        expectedRevision: queued.revision,
      });
      expect(updated.prompt).toBe("Edited");
      await expectRejection(api.removeQueuedFollowUp(session.id, queued.queuePosition, queued.revision)).toThrow();
      await api.removeQueuedFollowUp(session.id, updated.queuePosition, updated.revision);
      const hold = await api.retainResources(session.id);
      hold.close();
      hold.close();
      expect(reader.deps.sessionService.store.get(session.id)).toBeNull();
      expect(await reader.deps.sessionService.get(session.id)).toBeNull();
      await api.followup({ sessionId: session.id, prompt: "Follow up on Laptop" });
      expect((await source.deps.sessionQueueEntriesService.listPendingBySession(session.id)).length).toBeGreaterThan(0);
      await api.stop(session.id);
      expect(stops).toBe(1);
      expect(sent).toContain("session.followUp");
      expect(sent).toContain("session.interrupt");
      const foreign = await reader.deps.projectService.create({ name: "Foreign" });
      const other = createSessionsApi(reader.deps, { projectId: foreign.id, project: { ...foreign, shorthand: "F" } });
      const before = sent.length;
      await expectRejection(other.stop(session.id)).toThrow("Session not found");
      expect(sent).toHaveLength(before);
    } finally {
      for (const undo of restore) undo();
    }
  },
  () => createTestHarnessRegistry([createTestHarnessRecord("remote")]),
);

testWithApp(
  "local execution availability needs no account device; remote history requires a matching online owner",
  async (open) => {
    const handle = await open();
    const restore: Array<() => void> = [];
    try {
      const project = await handle.deps.projectService.create({ name: "Availability" });
      const local = await handle.deps.sessionService.create({
        project_id: project.id,
        title: "Local",
        agent: "test.agent",
      });
      const api = createSessionsApi(handle.deps, { projectId: project.id, project: { ...project, shorthand: "AV" } });
      const remote = {
        ...local,
        id: "remote",
        device: { ownerId: "owner", id: "laptop", name: "Laptop" },
        workspace_id: null,
        approval_requests: [],
      };
      const personal = spyOn(handle.deps.personalHistoryService, "getSession").mockImplementation(async (id) =>
        id === remote.id ? remote : null,
      );
      restore.push(() => personal.mockRestore());
      expect(await api.getExecutionState(local.id)).toEqual({ kind: "local", available: true });
      expect(await api.getExecutionState(remote.id)).toMatchObject({ kind: "remote", available: false });
      const status = spyOn(handle.deps.accountService, "status").mockResolvedValue({
        login: {
          accountId: "owner",
          deviceId: "here",
          managerOrigin: "https://manager.test",
          relayOrigin: "https://relay.test",
        },
        features: null,
        cloudProjects: [],
        cloudProjectsLoaded: true,
      });
      const devices = spyOn(handle.deps.accountService, "devices").mockResolvedValue([]);
      restore.push(
        () => status.mockRestore(),
        () => devices.mockRestore(),
      );
      expect(await api.getExecutionState(local.id)).toEqual({ kind: "local", available: true });
      expect(await api.getExecutionState(remote.id)).toMatchObject({ available: false });
      devices.mockResolvedValue([
        { id: "laptop", name: "Laptop", online: true, current: false, platform: "test", createdAt: "", lastSeenAt: "" },
      ]);
      expect(await api.getExecutionState(remote.id)).toMatchObject({ kind: "remote", available: true });
      devices.mockRejectedValue(new Error("Unavailable"));
      expect(await api.getExecutionState(remote.id)).toMatchObject({ available: false });
      expect(await api.getExecutionState(local.id)).toEqual({ kind: "local", available: true });
    } finally {
      for (const undo of restore) undo();
      await handle.close();
    }
  },
);
