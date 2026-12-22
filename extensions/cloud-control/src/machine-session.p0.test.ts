import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import type { CommandContext } from "@pstdio/sdk/extensions";
import { makeCommandContext } from "@pstdio/sdk/testing";
import { savePreference } from "./cloud-records";
import { localMachineFixture } from "./local-machine.test-fixture";
import { createMachineCommands } from "./machine-commands";
import { createRunStorage } from "./testing/run-storage-fixture";

test("connecting to a relay machine replaces its legacy binding and reuses the Codex session", async () => {
  const f = await localMachineFixture((request) => {
    const path = new URL(request.url).pathname;
    if (path.endsWith("/capabilities")) return Response.json({ requests: true });
    if (path.endsWith("/conversations")) return Response.json({ items: [] });
    return Response.json({
      id: f.ref.machineId,
      external_id: "Agent",
      state: "ready",
      metadata: { "pstdio.device_id": "relay-device", "pstdio.workspace_id": "relay-workspace" },
    });
  });
  const storage = createRunStorage();
  const ctx = makeCommandContext({ storage, params: {}, overrides: { extensionId: "pstdio.cloud-control" } });
  ctx.account.devices = async () => [
    {
      id: "relay-device",
      name: "Relay device",
      platform: "linux",
      current: false,
      online: true,
      createdAt: "2026-01-01T00:00:00Z",
      lastSeenAt: "2026-01-01T00:00:00Z",
    },
  ];

  const createSession: CommandContext["sessions"]["create"] = async (input) => {
    const timestamp = new Date().toISOString();
    const session: Awaited<ReturnType<CommandContext["sessions"]["create"]>> = {
      id: randomUUID(),
      type: "session",
      title: input.title,
      status: "completed",
      archived: false,
      agent: input.harness?.harnessId ?? null,
      cwd: null,
      lastSelectedModel: null,
      workspaceId: null,
      originalSessionId: null,
      createdAt: timestamp,
      updatedAt: timestamp,
      lastRequestStarted: null,
      lastRequestEnded: null,
      usage: null,
      last_selected_model: null,
      workspace_id: null,
      original_session_id: null,
      created_at: timestamp,
      updated_at: timestamp,
      last_request_started: null,
      last_request_ended: null,
      anchors_json: [],
    };
    return session;
  };
  const legacySession = await createSession({
    title: "Previously connected",
    harness: { harnessId: "pstdio.cloud-control.harness.agent" },
  });
  const created: Awaited<ReturnType<typeof createSession>>[] = [];
  const opened: unknown[] = [];
  ctx.navigation.open = (target) => {
    opened.push(target);
  };
  ctx.sessions.create = async (input) => {
    expect(input).toMatchObject({
      deviceId: "relay-device",
      workspaceId: "relay-workspace",
      harness: { harnessId: "pstdio.harness-codex.harness.codex" },
    });
    const session = await createSession(input);
    created.push(session);
    return session;
  };
  ctx.sessions.get = async (id) => {
    const session = [legacySession, ...created].find((item) => item.id === id);
    return session
      ? { ...session, projectId: ctx.projectId, agentSessionId: null, sessionFileId: null, params: null }
      : null;
  };
  const key = `machine-session:${f.ref.instanceId}:${f.ref.machineId}`;
  const { connectMachine } = createMachineCommands(() => f.ref.instances);
  const connect = () => connectMachine.run(ctx, { instance: f.ref.instanceId, machineId: f.ref.machineId });

  try {
    await savePreference(storage, key, legacySession.id);
    const connected = await connect();
    expect(connected.sessionId).toBe(created[0]?.id);
    expect(connected.sessionId).not.toBe(legacySession.id);
    expect(await connect()).toEqual(connected);
    expect(created).toHaveLength(1);
    expect(opened).toHaveLength(2);
  } finally {
    await f.close();
  }
});
