import { expect, test } from "bun:test";
import type { AutomationRun, InvocationSubject } from "@pstdio/sdk/extensions";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { prepareBindingApproval } from "./binding-approval";
import { writeBinding } from "./inbound-store";
import { readConnection, writeConnection } from "./store";

test("only the verified Channels-owned binding run can read an approved target", async () => {
  const commandId = "pstdio.channels.command.prepare-binding-approval";
  const storage = createMemoryStorage();
  const deviceId = "local-device";
  const projectId = "project";
  await writeConnection(storage, (await readConnection(storage)).record, {
    schema: 1,
    teamId: "T123",
    inboundAppId: "A123",
    deviceId,
    workspaceId: "workspace",
    desired: false,
    generation: 1,
    health: "stopped",
    runId: null,
  });
  const ownedRun: AutomationRun = {
    id: "channels-run",
    projectId,
    commandId,
    status: "running",
    createdAt: new Date().toISOString(),
    startedAt: null,
    finishedAt: null,
    result: null,
    error: null,
  };
  const retired: unknown[] = [];
  const context = (subject: InvocationSubject) =>
    makeCommandContext({
      storage,
      params: {},
      overrides: {
        projectId,
        invocation: { authority: { version: 1, projectId, deviceId, subject } },
        account: { projectSyncStatus: async () => ({ state: "local", offlineReady: true }) },
        automation: { get: async (id) => (id === ownedRun.id ? ownedRun : undefined) },
        commands: {
          async execute(ref, input) {
            if (ref.id === "external-fence-binding") {
              retired.push(input?.params);
              return { ok: true, status: "success", value: { contractVersion: 1, fenced: true } as never };
            }
            expect(ref.id).toBe("external-policy");
            expect(input?.params as unknown).toEqual({
              agentId: "agent-a",
              teamId: "T123",
              appId: "A123",
              channelId: "C123",
            });
            return {
              ok: true,
              status: "success",
              value: { contractVersion: 1, agentId: "agent-a", revision: "approved" } as never,
            };
          },
        },
      },
    });
  const request = {
    channelId: "C123",
    agentId: "agent-a",
    connectionRevision: (await readConnection(storage)).record.revision,
    expiresAt: Date.now() + 10_000,
  };
  const job = { kind: "automation", commandRef: commandId, runId: ownedRun.id, deviceId } as const;
  await expect(prepareBindingApproval.run(context({ ...job, runId: "foreign-run" }), request)).rejects.toMatchObject({
    code: "target_unavailable",
  });
  await expect(prepareBindingApproval.run(context(job), { ...request, expiresAt: 0 })).rejects.toMatchObject({
    code: "target_unavailable",
  });
  expect(await prepareBindingApproval.run(context(job), request)).toEqual({ agentId: "agent-a", revision: "approved" });

  await writeBinding(storage, {
    schema: 1,
    generation: 1,
    enabled: true,
    teamId: "T123",
    appId: "A123",
    channelId: "C123",
    senderIds: ["U123"],
    workspaceId: "workspace",
    agentTarget: { agentId: "agent-a", revision: "approved" },
  });
  const saved = await readConnection(storage);
  if (!saved.value) throw new Error("Missing connection");
  const { inboundAppId: _removed, ...disconnected } = saved.value;
  await writeConnection(storage, saved.record, disconnected);
  const updated = { ...request, generation: 1, connectionRevision: (await readConnection(storage)).record.revision };
  await expect(prepareBindingApproval.run(context(job), updated)).rejects.toMatchObject({ code: "target_unavailable" });
  expect(await prepareBindingApproval.run(context(job), { ...updated, agentId: undefined })).toBeNull();
  expect(retired).toEqual([
    { agentId: "agent-a", revision: "approved", teamId: "T123", appId: "A123", channelId: "C123", generation: 2 },
  ]);
});
