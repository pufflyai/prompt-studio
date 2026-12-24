import { expect, test } from "bun:test";
import type { AutomationRun, InvocationSubject } from "@pstdio/sdk/extensions";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { retireBinding } from "./binding-retirement";
import { inboundCommands } from "./bindings";
import { type Binding, readBinding, writeBinding } from "./inbound-store";
import { channelIndexes, readConnection, readDestination, writeConnection } from "./store";

test("an owner can save a Supervisor source directly and only the Channels job can finish its retirement", async () => {
  const commandId = "pstdio.channels.command.prepare-binding-approval";
  const storage = createMemoryStorage({ indexes: channelIndexes });
  const deviceId = "local-device";
  const projectId = "project";
  await writeConnection(storage, (await readConnection(storage)).record, {
    schema: 1,
    teamId: "T123",
    inboundAppId: "A123",
    deviceId,
    workspaceId: "workspace",
    desired: true,
    generation: 1,
    health: "verified",
    runId: "channels-run",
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
  let canFence = false;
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
              expect(input?.params as unknown).toEqual({
                agentId: "agent-a",
                appId: "A123",
                teamId: "T123",
                channelId: "C123",
                generation: 2,
                revision: "approved",
              });
              if (!canFence) return { ok: false, status: "error", code: "target_unavailable", reason: "Unavailable" };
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
  const input = { channelId: "C123", senderIds: "U123", agentId: "agent-a" };
  const owner = context({ kind: "human", principalId: "local-owner" });
  const savedSource = await inboundCommands.configureBinding.run(owner, input);
  expect(savedSource).toMatchObject({
    enabled: true,
    generation: 1,
    agentTarget: { agentId: "agent-a", revision: "approved" },
  });
  expect((await readDestination(storage, "default")).value).toMatchObject({
    teamId: "T123",
    channelId: "C123",
    fromSource: true,
  });
  const retirement = { channelId: "C123", generation: 2 };
  const job = { kind: "automation", commandRef: commandId, runId: ownedRun.id, deviceId } as const;
  await expect(inboundCommands.configureBinding.run(context(job), input)).rejects.toMatchObject({
    code: "access_denied",
  });
  if (!savedSource) throw new Error("Missing source");
  const previous = savedSource;
  const pending: Binding = {
    ...previous,
    schema: 1,
    workspaceId: "workspace",
    senderIds: ["U123"],
    generation: 2,
    enabled: false,
    pendingRetirement: { previous, enableAfterRetirement: true },
  };
  await writeBinding(storage, pending, (await readBinding(storage, "C123")).record);
  await expect(retireBinding.run(context({ ...job, runId: "foreign-run" }), retirement)).rejects.toMatchObject({
    code: "target_unavailable",
  });
  await expect(retireBinding.run(context(job), retirement)).rejects.toMatchObject({
    code: "target_unavailable",
  });
  expect((await readBinding(storage, "C123")).value).toEqual(pending);
  const saved = await readConnection(storage);
  if (!saved.value) throw new Error("Missing connection");
  const { inboundAppId: _removed, ...disconnected } = saved.value;
  await writeConnection(storage, saved.record, disconnected);
  canFence = true;
  expect(await retireBinding.run(context(job), retirement)).toBeNull();
  const finished = (await readBinding(storage, "C123")).value;
  expect(finished).toMatchObject({ enabled: true, generation: 2 });
  expect(finished?.pendingRetirement).toBeUndefined();
});
