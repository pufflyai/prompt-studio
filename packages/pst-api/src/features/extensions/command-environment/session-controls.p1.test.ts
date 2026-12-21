import { expect, test } from "bun:test";
import { createInvocationScope } from "pst-extensions";
import { expectRejection } from "../../../test-utils/expect-rejection";
import { folderProjectInput } from "../../../test-utils/folder-project-input";
import { describeProjectApp } from "../../../test-utils/test-project-home";
import { type EndpointApp, testWithApp } from "../../../test-utils/test-with-app";
import {
  createTestHarnessRecord,
  createTestHarnessRegistry,
  testHarnessId,
} from "../../harnesses/test-harness-registry";
import { sessionEvents } from "../../sessions/endpoints/session-events.fixture";
import { inertSessionChannelHooks } from "../../sessions/session-store.test-utils";
import { createSessionsApi } from "./sessions";

const fixture = async (handle: EndpointApp) => {
  const project = await handle.deps.projectService.create({ name: "Session controls" });
  const api = createSessionsApi(handle.deps, { projectId: project.id, project: { ...project, shorthand: "SC" } });
  const session = await handle.deps.sessionService.create({
    project_id: project.id,
    title: "Session",
    agent: testHarnessId("controls"),
  });
  return { project, api, session };
};

describeProjectApp("extension session controls", (setup) => {
  let handle: EndpointApp;
  let storageRoot: string;
  setup(
    (host, _root, storage) => {
      handle = host;
      storageRoot = storage;
    },
    () => ({ harnessRegistry: createTestHarnessRegistry([createTestHarnessRecord("controls")]) }),
  );
  test("extensions rename, archive, inspect activity, and delete inactive sessions", async () => {
    const { project, api, session } = await fixture(handle);
    expect(await api.rename(session.id, " Renamed ")).toMatchObject({ title: "Renamed" });
    await expectRejection(api.rename(session.id, "  ")).toThrow();
    await expectRejection(api.delete(session.id)).toThrow("Stop active or queued work");
    await api.stop(session.id);
    expect(await api.archive(session.id)).toMatchObject({ archived: true });
    if (handle.deps.extensionApiMode.storage === "legacy") {
      expect((await api.listActivity(session.id)).items).toContainEqual(
        expect.objectContaining({ eventType: "session_archived" }),
      );
    } else {
      expect(await sessionEvents(handle, storageRoot, project.id, session.id)).toContainEqual(
        expect.objectContaining({ event_type: "session_archived" }),
      );
    }
    await api.delete(session.id);
    expect(await api.get(session.id)).toBeNull();
  });

  test("extensions read conversation snapshots and stream live messages without owning execution", async () => {
    const { api, session } = await fixture(handle);
    const entry = handle.deps.sessionService.store.create(session.id, inertSessionChannelHooks);
    const conversation = await entry.conversationReady;
    const message = { id: "message", role: "assistant" as const, parts: [{ type: "text" as const, text: "Hello" }] };
    conversation.push({ op: "add", path: "/messages/0", value: message });
    expect(await api.getConversation(session.id)).toMatchObject({ session: { id: session.id }, messages: [message] });
    expect(await api.getConversationSources(session.id)).toMatchObject({ checkpoint: null, native: null });
    const controller = new AbortController();
    const snapshot = Promise.withResolvers<void>();
    const releaseSnapshot = Promise.withResolvers<void>();
    const update = Promise.withResolvers<unknown>();
    const streaming = api.stream(
      session.id,
      async (event) => {
        if (event.event !== "patch") return;
        if (event.data.path !== "/messages") return;
        if (!Array.isArray(event.data.value) || event.data.value.length !== 1) {
          update.resolve(event.data.value);
          return;
        }
        expect(event.data.value).toEqual([message]);
        snapshot.resolve();
        await releaseSnapshot.promise;
      },
      { signal: controller.signal },
    );
    try {
      await snapshot.promise;
      const edited = { ...message, parts: [{ type: "text" as const, text: "Updated" }] };
      const next = { ...message, id: "next" };
      conversation.push({ op: "replace", path: "/messages/0", value: edited });
      conversation.push({ op: "add", path: "/messages/1", value: next });
      releaseSnapshot.resolve();
      expect(await update.promise).toEqual([edited, next]);
    } finally {
      releaseSnapshot.resolve();
      controller.abort();
      await streaming;
    }
    expect(handle.deps.sessionService.store.get(session.id)).toBe(entry);
    expect(entry.cancellationRequested).toBe(false);
    handle.deps.sessionService.store.remove(session.id);
  });

  test("one conversation observation follows two runs while its queue read is pending", () => observeRuns(handle));
});
describeProjectApp("extension session mutations", (setup) => {
  let handle: EndpointApp;
  setup(
    (host) => {
      handle = host;
    },
    () => ({ harnessRegistry: createTestHarnessRegistry([createTestHarnessRecord("controls")]) }),
  );
  test("extensions resolve pending tool approvals", async () => {
    const { api, session } = await fixture(handle);
    const entry = handle.deps.sessionService.store.create(session.id, inertSessionChannelHooks);
    const approval = entry.approvalService.requestApproval({
      id: "approval",
      toolName: "write",
      toolInput: {},
      toolUseId: "write",
    });
    await api.approve(session.id, { id: "approval", decision: "deny" });
    expect(await approval).toMatchObject({ decision: "deny" });
    handle.deps.sessionService.store.remove(session.id);
    await expectRejection(api.approve(session.id, { id: "approval", decision: "approve" })).toThrow();
  });

  test("extension follow-ups deliver structured answers to the active native question", async () => {
    const { api, session } = await fixture(handle);
    handle.deps.sessionService.store.create(session.id, inertSessionChannelHooks);
    const answered: unknown[] = [];
    handle.deps.sessionService.store.setSession(session.id, {
      done: new Promise(() => {}),
      stop: () => {},
      replyQuestion: async (response) => {
        answered.push(response);
      },
    });
    await api.followup({ sessionId: session.id, questionResponse: { callId: "question", answers: [["Blue"]] } });
    expect(answered).toEqual([{ callId: "question", answers: [["Blue"]] }]);
    expect((await api.getQueuedFollowUps(session.id)).requests).toBeEmpty();
    handle.deps.sessionService.store.remove(session.id);
  });

  test("extensions remove and reorder pending follow-ups with revision guards", async () => {
    const { api, session } = await fixture(handle);
    const service = handle.deps.sessionService;
    await service.insertEntryForActive({ id: session.id, prompt: "First", request_kind: "follow_up" });
    await service.insertEntryForActive({ id: session.id, prompt: "Second", request_kind: "follow_up" });
    const { requests } = await api.getQueuedFollowUps(session.id);
    const second = requests[1];
    await expectRejection(
      api.moveQueuedFollowUp(session.id, second.queuePosition, { direction: "up", steps: 0 }),
    ).toThrow();
    const moved = await api.moveQueuedFollowUp(session.id, second.queuePosition, {
      direction: "up",
      expectedRevision: second.revision,
      expectedOrder: requests.map(({ queuePosition, revision }) => ({ queuePosition, revision })),
    });
    expect(moved.queuePosition).toBe(requests[0].queuePosition);
    expect((await api.getQueuedMessages(session.id)).messages).toHaveLength(2);
    await expectRejection(api.removeQueuedFollowUp(session.id, moved.queuePosition, "stale")).toThrow();
    const updated = (await api.getQueuedFollowUps(session.id)).requests[0];
    expect(updated.prompt).toBe("Second");
    await api.removeQueuedFollowUp(session.id, updated.queuePosition, updated.revision);
    expect((await api.getQueuedFollowUps(session.id)).requests.map((request) => request.prompt)).toEqual(["First"]);
  });

  test("extensions upload, read, submit, and delete project session attachments", async () => {
    const { api } = await fixture(handle);
    const attachment = await api.uploadAttachment({ name: "note.txt", data: new TextEncoder().encode("A note") });
    expect(new TextDecoder().decode(await api.readAttachment(attachment.fileId))).toBe("A note");
    await api.deleteAttachment(attachment.fileId);
    await expectRejection(api.readAttachment(attachment.fileId)).toThrow();
    await expectRejection(api.uploadAttachment({ name: "file.exe", data: new Uint8Array() })).toThrow();
  });

  test("session operations reject foreign sessions and cancelled invocations", async () => {
    const { api } = await fixture(handle);
    const foreign = await fixture(handle);
    const id = foreign.session.id;
    for (const action of [
      () => api.getConversation(id),
      () => api.getConversationSources(id),
      () => api.getQueuedMessages(id),
      () => api.rename(id, "Changed"),
      () => api.archive(id),
      () => api.delete(id),
      () => api.approve(id, { id: "a", decision: "approve" }),
      () => api.getHarnessCommands(id),
      () => api.invokeHarnessOperation(id, { kind: "command", text: "/help" }),
      () => api.removeQueuedFollowUp(id, 1),
      () => api.moveQueuedFollowUp(id, 1, { direction: "up" }),
      () => api.listActivity(id),
      () => api.stream(id, () => {}),
      () => api.retainResources(id),
    ])
      await expectRejection(action()).toThrow("Session not found");
    const controller = new AbortController();
    const cancelled = createSessionsApi(handle.deps, {
      projectId: foreign.project.id,
      project: { ...foreign.project, shorthand: "F" },
      signal: controller.signal,
    });
    controller.abort();
    await expectRejection(cancelled.rename(id, "Changed")).toThrow();
    await expectRejection(cancelled.getConversation(id)).toThrow();
    await expectRejection(cancelled.stream(id, () => {})).toThrow();
    expect((await foreign.api.get(id))?.title).toBe("Session");
  });

  test("extensions resolve native identities only in their project and apply status transitions", async () => {
    const { api, session } = await fixture(handle);
    const foreign = await fixture(handle);
    for (const id of [session.id, foreign.session.id])
      await handle.deps.sessionService.update(id, {
        agent_session_id: "native-shared",
        params_json: { thinking: "high" },
      });
    expect(await api.get(session.id)).toMatchObject({ agentSessionId: "native-shared", params: { thinking: "high" } });
    expect(await api.resolveSessionId({ harnessId: testHarnessId("controls"), agentSessionId: "native-shared" })).toBe(
      session.id,
    );
    expect(await api.resolveSessionId({ harnessId: testHarnessId("controls"), agentSessionId: "missing" })).toBeNull();
    expect(await api.updateStatus(session.id, "awaiting_input")).toMatchObject({ status: "awaiting_input" });
    expect(await api.updateStatus(session.id, "cancelled")).toMatchObject({ status: "cancelled" });
    expect((await api.get(session.id))?.lastExit?.cause).toBe("user_stop");
  });

  test("session attachment access rejects foreign files and preserves submitted files", async () => {
    const { api, session } = await fixture(handle);
    const foreign = await fixture(handle);
    const attachment = await api.uploadAttachment({ name: "note.txt", data: new TextEncoder().encode("A note") });
    await expectRejection(foreign.api.readAttachment(attachment.fileId)).toThrow("not found");
    await expectRejection(foreign.api.deleteAttachment(attachment.fileId)).toThrow("not found");
    await handle.deps.sessionService.insertEntryForActive({
      id: session.id,
      prompt: "Read",
      request_kind: "follow_up",
      attachments_json: [{ file_id: attachment.fileId }],
    });
    await expectRejection(api.deleteAttachment(attachment.fileId)).toThrow("already submitted");
  });

  test("ending an invocation stops its stream without stopping the session", async () => {
    const { project, session } = await fixture(handle);
    const controller = new AbortController();
    const scope = createInvocationScope({ parent: controller.signal, logger: { info() {}, warn() {}, error() {} } });
    const api = createSessionsApi(handle.deps, {
      projectId: project.id,
      project: { ...project, shorthand: "SC" },
      signal: scope.signal,
      scope,
    });
    const entry = handle.deps.sessionService.store.create(session.id, inertSessionChannelHooks);
    const ready = Promise.withResolvers<void>();
    const subscription = api.stream(session.id, (event) => {
      if (event.event === "patch") ready.resolve();
    });
    await ready.promise;
    const retained = await api.retainResources(session.id);
    await scope.close();
    expect(scope.signal.aborted).toBe(false);
    await subscription;
    retained.close();
    expect(handle.deps.sessionService.store.get(session.id)).toBe(entry);
    expect(entry.cancellationRequested).toBe(false);
    handle.deps.sessionService.store.remove(session.id);
  });
});

testWithApp("extensions discover and invoke native commands before and after session creation", async (open) => {
  const calls: string[] = [];
  const registry = createTestHarnessRegistry([
    createTestHarnessRecord("commands", {
      provider: {
        getCommandState: () => ({ slashCommands: true, commands: [{ name: "/plan", description: "Plan" }], modes: [] }),
        prepareOperation: (_ctx, _input, operation) => ({
          execution: "exclusive",
          invoke: async () => {
            if (operation.kind === "command") calls.push(operation.text);
            return { kind: "completed", message: "Native result" };
          },
        }),
      },
    }),
  ]);
  const isolated = await open({ harnessRegistry: registry });
  try {
    const response = await isolated.app.request("/v1/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(folderProjectInput({ name: "Native extension commands" })),
    });
    const project = await response.json();
    const api = createSessionsApi(isolated.deps, { projectId: project.id, project: { ...project, shorthand: "NC" } });
    const harness = { harnessId: testHarnessId("commands") };
    await expectRejection(
      api.create({ title: "Mixed", harness, prompt: "Work", operation: { kind: "command", text: "/plan" } }),
    ).toThrow("cannot be combined");
    expect((await api.getDraftHarnessCommands({ harness })).commands[0].name).toBe("/plan");
    expect(await isolated.deps.sessionService.list(project.id)).toBeEmpty();
    const session = await api.create({ title: "Native", harness, operation: { kind: "command", text: "/plan" } });
    expect(session.operationResult).toEqual({ status: "completed", message: "Native result" });
    await api.stream(session.id, () => {});
    expect((await api.getHarnessCommands(session.id)).commands[0].name).toBe("/plan");
    await expectRejection(
      api.invokeHarnessOperation(session.id, { kind: "command", text: "/plan" }, "outdated-harness"),
    ).toThrow("harness changed");
    expect(await api.invokeHarnessOperation(session.id, { kind: "command", text: "/plan" }, harness.harnessId)).toEqual(
      { status: "completed", message: "Native result" },
    );
    expect(calls).toEqual(["/plan", "/plan"]);
    await api.stream(session.id, () => {});
  } finally {
    await isolated.close();
  }
});

const observeRuns = async (handle: EndpointApp) => {
  const { project, session } = await fixture(handle);
  const { deps } = handle;
  const service = deps.sessionService;
  await service.transitionStatus(session.id, "completed");
  const releaseQueue = Promise.withResolvers<void>();
  const queueReading = Promise.withResolvers<void>();
  const api = createSessionsApi(
    {
      ...deps,
      sessionQueueEntriesService: {
        ...deps.sessionQueueEntriesService,
        async listUndispatchedBySession(id) {
          queueReading.resolve();
          await releaseQueue.promise;
          return deps.sessionQueueEntriesService.listUndispatchedBySession(id);
        },
      },
    },
    { projectId: project.id, project: { ...project, shorthand: "SC" } },
  );
  const controller = new AbortController();
  const idle = Promise.withResolvers<void>();
  const replies = new Map(["first", "second"].map((id) => [id, Promise.withResolvers<void>()]));
  const completed = Promise.withResolvers<void>();
  let receivedFirst = false;
  const options = { signal: controller.signal, follow: true };
  const watching = api.stream(
    session.id,
    (event) => {
      if (event.event !== "patch") return;
      const { path, value } = event.data;
      if (path === "/session_status" && receivedFirst && (value as { status: string }).status === "completed") {
        completed.resolve();
      }
      if (path === "/messages") idle.resolve();
      if (!/^\/messages(?:\/\d+)?$/.test(path)) return;
      for (const message of Array.isArray(value) ? value : [value]) {
        const id = (message as { id?: string } | null)?.id;
        if (!id) continue;
        if (id === "first") receivedFirst = true;
        replies.get(id)?.resolve();
      }
    },
    options,
  );
  const receive = (promise: Promise<void>) =>
    Promise.race([promise.then(() => "received"), watching.then(() => "closed")]);
  const run = async (id: string) => {
    await service.resume(session.id);
    const entry = service.store.create(session.id, inertSessionChannelHooks, async () => []);
    const conversation = await entry.conversationReady;
    conversation.push({
      op: "add",
      path: "/messages/0",
      value: { id, role: "assistant", parts: [{ type: "text", text: id }] },
    });
    expect(await receive(replies.get(id)!.promise)).toBe("received");
  };
  try {
    await queueReading.promise;
    expect(await receive(idle.promise)).toBe("received");
    await run("first");
    service.store.remove(session.id);
    await service.transitionStatus(session.id, "completed");
    expect(await receive(completed.promise)).toBe("received");
    await run("second");
  } finally {
    controller.abort();
    releaseQueue.resolve();
    await watching;
    service.store.remove(session.id);
  }
};
