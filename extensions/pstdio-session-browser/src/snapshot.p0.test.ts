import { expect, test } from "bun:test";
import { projectRecordId } from "@pstdio/sdk/data";
import type { ExtensionSessionsApi, SessionMessage } from "@pstdio/sdk/extensions";
import extension from "../extension";
import { sessionStorage } from "./session-storage.test-fixture";

type SessionDetails = Awaited<ReturnType<ExtensionSessionsApi["getConversation"]>>["session"];

import { makeCommandContext } from "@pstdio/sdk/testing";
import { readSnapshot } from "./snapshot";

const session: SessionDetails = {
  id: "s",
  title: "Saved",
  status: "in_progress",
  archived: false,
  agent: "agent",
  cwd: null,
  lastSelectedModel: "A",
  workspaceId: null,
  originalSessionId: null,
  createdAt: "",
  updatedAt: "",
  lastRequestStarted: null,
  lastRequestEnded: null,
  usage: null,
  projectId: "p",
  agentSessionId: "native",
  sessionFileId: null,
  params: { thinking: "low" },
  device: { ownerId: "owner", id: "laptop", name: "Laptop" },
};
const queue = { requests: [], activeRunStartedAt: "run", steeringAvailable: false, steeringUnavailableReason: null };
const fixture = (remote: boolean, available: boolean) =>
  makeCommandContext({
    storage: sessionStorage(),
    params: {},
    projectId: "p",
    overrides: {
      workspaces: { list: async () => [] },
      account: {
        devices: async () => [],
        status: async () => {
          throw new Error("Local sessions must not infer ownership from account login");
        },
      },
      sessions: {
        get: async () => ({
          ...session,
          usage: null,
          anchors_json: [],
          last_selected_model: session.lastSelectedModel,
          workspace_id: session.workspaceId,
          original_session_id: session.originalSessionId,
          created_at: session.createdAt,
          updated_at: session.updatedAt,
          last_request_started: session.lastRequestStarted,
          last_request_ended: session.lastRequestEnded,
        }),
        getConversationSources: async () => ({
          checkpoint: [],
          native: null,
          checkpointError: null,
          nativeError: null,
        }),
        getConversation: async () => ({ session: remote ? session : { ...session, device: undefined }, messages: [] }),
        getQueuedMessages: async () => ({ messages: [], queue }),
        getExecutionState: async () => ({
          kind: remote ? "remote" : "local",
          available,
          device: remote ? { id: "laptop", name: "Laptop" } : undefined,
        }),
        getHarnessCommands: async () => ({ harnessId: "agent", commands: [], modes: [], slashCommands: true }),
        getForkState: async () => ({ supported: false, disabledReason: null }),
      },
    },
  });

test("online remote owners keep controls and unavailable history becomes read only", async () => {
  const resource = { type: "session", id: "s", extensionId: "pstdio", projectId: "p" };
  expect(await readSnapshot(fixture(true, true), resource)).toMatchObject({
    readOnly: false,
    nativeHarnessAccount: { controlId: "harness", remote: true },
    notice: "",
  });
  expect(await readSnapshot(fixture(true, false), resource)).toMatchObject({ readOnly: true });
  expect(await readSnapshot(fixture(false, true), resource)).toMatchObject({
    readOnly: false,
    nativeHarnessAccount: { controlId: "harness", remote: false },
  });
});

test.each([
  "Codex app-server connection closed.",
  "Claude Code CLI is unavailable.",
])("a saved session still shows its messages when command discovery reports %s", async (error) => {
  const ctx = fixture(false, true);
  const messages: SessionMessage[] = [{ id: "saved", role: "user", parts: [{ type: "text", text: "Saved message" }] }];
  ctx.sessions.getConversation = async () => ({
    session: { ...session, status: "completed" },
    messages,
  });
  ctx.sessions.getHarnessCommands = async () => {
    throw new Error(error);
  };
  expect(await readSnapshot(ctx, { type: "session", id: "s" })).toMatchObject({
    messages,
    harness: { commands: [], modes: [] },
  });
});

test("a project without a local folder keeps a usable composer and explicit public host bindings", async () => {
  const ctx = fixture(false, true);
  const snapshot = await readSnapshot(ctx);
  expect(snapshot.submitDisabled).not.toBe(true);
  expect(snapshot.nativeLinks).toBe(true);
  expect(snapshot.nativeHarnessAccount).toEqual({ controlId: "harness" });
});

test("a remote-device draft keeps its public host binding across reload without discovering a local harness", async () => {
  const ctx = fixture(false, true);
  ctx.account.devices = async () => [
    { id: "laptop", name: "Laptop", current: false, online: true, platform: "test", createdAt: "", lastSeenAt: "" },
  ];
  ctx.sessions.getDraftHarnessCommands = async () => {
    throw new Error("Remote draft must not discover local harness commands");
  };
  await ctx.storage.records.commit({
    operationId: ctx.storage.records.ids.create(),
    edits: [
      { kind: "setting", id: projectRecordId(ctx.projectId, "draft:draft"), replace: { fileId: "old-shared-draft" } },
    ],
  });
  const snapshot = await readSnapshot(ctx, undefined, {
    device: "laptop",
    harness: { harnessId: "remote-agent", model: "B" },
  });
  expect(snapshot).toMatchObject({
    nativeHarnessAccount: { controlId: "harness", remote: true },
    values: { device: "laptop", harness: { harnessId: "remote-agent", model: "B" } },
  });
  expect(snapshot.submitDisabled).not.toBe(true);
  expect(snapshot.harness).toBeUndefined();
});

test("unavailable remote queue leaves online execution usable with a refresh operation", async () => {
  const ctx = fixture(true, true);
  ctx.sessions.getQueuedMessages = async () => {
    throw new Error("Queue connection interrupted");
  };
  const snapshot = await readSnapshot(ctx, { type: "session", id: "s", extensionId: "pstdio" });
  expect(snapshot).toMatchObject({
    readOnly: false,
    queueReadOnly: true,
    operations: [{ id: "connection", refresh: true }, { id: "refresh-queue" }],
  });
  expect(snapshot.messages).toEqual([]);
  expect(snapshot.queuedFollowUps).toBeUndefined();
});

test("local reply fork stays available while later work continues without a harness capability query", async () => {
  const ctx = fixture(false, true);
  ctx.sessions.getForkState = async () => {
    throw new Error("Reply actions must use the host fork operation, not harness capability discovery.");
  };
  const snapshot = await readSnapshot(ctx, { type: "session", id: "s", extensionId: "pstdio" });
  expect(snapshot).toMatchObject({ streaming: true, fork: { disabledReason: null } });
});

test("native failure and clearing preserve queue and offline device feedback", async () => {
  const { saveNativeSubmission } = await import("./native-submission");
  const resource = { type: "session", id: "s", extensionId: "pstdio", projectId: "p" };
  for (const remote of [false, true]) {
    const ctx = fixture(remote, !remote);
    const get = ctx.sessions.get;
    ctx.sessions.get = async (id) => ({ ...(await get(id))!, status: "failed", lastRequestStarted: "native" });
    ctx.sessions.getConversation = async () => ({
      session: { ...session, status: "failed", lastRequestStarted: "native" },
      messages: [],
    });
    if (!remote)
      ctx.sessions.getQueuedMessages = async () => {
        throw new Error("Queue is recovering");
      };
    await saveNativeSubmission(
      ctx,
      "s",
      { draft: { text: "/fail", attachments: [], values: {} }, operation: { kind: "command", text: "/fail" } },
      "before",
      true,
      "native",
    );
    expect((await readSnapshot(ctx, resource)).notice).toBe(
      remote ? "Laptop is offline. Reconnect it before sending." : "Queue is recovering",
    );
  }
});

test("offline remote history exposes safe host refresh and hides unavailable workspace execution", async () => {
  const ctx = fixture(true, false);
  const get = ctx.sessions.get;
  ctx.sessions.get = async (id) => ({ ...(await get(id))!, workspaceId: "remote-workspace" });
  const snapshot = await readSnapshot(ctx, { type: "session", id: "s" });
  expect(snapshot.readOnly).toBe(true);
  expect(snapshot.operations).toContainEqual({ id: "connection", label: "Check connection", refresh: true });
  expect(snapshot.resources).toEqual([]);
  expect(snapshot.workspaceId).toBe("remote-workspace");
});

test("changing draft device selects an available workspace on that owner and preserves a valid saved choice", async () => {
  const ctx = fixture(false, true);
  ctx.account.devices = async () => [
    { id: "laptop", name: "Laptop", current: false, online: true, platform: "test", createdAt: "", lastSeenAt: "" },
  ];
  ctx.workspaces.list = async () =>
    [
      { id: "local", isDefault: true },
      { id: "remote-first", device: { id: "laptop", ownerId: "owner", name: "Laptop" } },
      { id: "remote-second", device: { id: "laptop", ownerId: "owner", name: "Laptop" } },
      { id: "other-device", isDefault: true, device: { id: "other", ownerId: "owner", name: "Other" } },
    ] as never;
  const changed = await readSnapshot(ctx, undefined, { device: "laptop", workspace: "" });
  expect(changed.values?.workspace).toBe("remote-first");
  expect(changed.nativeHarnessAccount?.remote).toBe(true);
  const stale = await readSnapshot(ctx, undefined, { device: "laptop", workspace: "local" });
  expect(stale.values?.workspace).toBe("remote-first");
  const saved = await readSnapshot(ctx, undefined, { device: "laptop", workspace: "remote-second" });
  expect(saved.values?.workspace).toBe("remote-second");
  ctx.workspaces.list = async () => [];
  const noFolder = await readSnapshot(ctx, undefined, { device: "laptop", workspace: "remote-second" });
  expect(noFolder.values?.workspace).toBe("");
  expect(noFolder.submitDisabled).toBe(false);
});

test("saved local replies offer the host fork action regardless of native harness support; remote history omits it", async () => {
  const local = fixture(false, true);
  local.sessions.getForkState = async () => ({
    supported: false,
    disabledReason: "This harness does not support forking conversations.",
  });
  const snapshot = await readSnapshot(local, { type: "session", id: "s" });
  expect(snapshot.fork).toEqual({ disabledReason: null });
  expect((await readSnapshot(fixture(true, true), { type: "session", id: "s" })).fork).toBeUndefined();
  expect((await readSnapshot(fixture(false, true))).fork).toBeUndefined();
});

test.each([
  "local",
  "online remote",
  "offline remote",
])("a qualified %s draft clears the initial loading guard", async (owner) => {
  const ctx = fixture(false, true);
  ctx.account.devices = async () => [
    {
      id: "laptop",
      name: "Laptop",
      current: false,
      online: owner === "online remote",
      platform: "test",
      createdAt: "",
      lastSeenAt: "",
    },
  ];
  const view = extension.views?.find(({ id }) => id === "conversation")?.body;
  if (view?.kind !== "chat") throw new Error("Missing conversation renderer");
  const snapshot = await readSnapshot(ctx, undefined, { device: owner === "local" ? "" : "laptop" });
  const shown = { ...view.initial, ...snapshot };
  expect(shown.readOnly).toBe(false);
  expect(shown.submitDisabled).toBe(owner === "offline remote");
});
