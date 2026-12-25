import { expect, test } from "bun:test";
import type { CommandContext } from "@pstdio/sdk/extensions";
import { makeCommandContext } from "@pstdio/sdk/testing";
import { fenceAgentBinding, resolveAgentRequest, resolveAgentTarget } from "./agent-target";
import { channelsStorage } from "./channels-storage.fixture";
import type { Binding, Inbound } from "./inbound-store";

const installation = { agentId: "agent-a", appId: "A123", teamId: "T123", channelId: "C123" };
const event: Inbound = {
  ...installation,
  schema: 1,
  id: "inbound1",
  conversationId: "thread",
  generation: 1,
  status: "submitting",
  createdAt: 0,
  senderId: "U123",
  kind: "app_mention",
  eventId: "Ev123",
  messageTs: "1710000000.000001",
  threadTs: "1710000000.000001",
};
const binding: Binding = {
  ...installation,
  schema: 1,
  generation: 1,
  enabled: true,
  senderIds: ["U123"],
  workspaceId: "workspace",
  agentTarget: { agentId: installation.agentId, revision: "approved" },
};
const context = (execute: CommandContext["commands"]["execute"]) =>
  makeCommandContext({ storage: channelsStorage(), params: {}, overrides: { commands: { execute } } });

test("fails closed for missing or incompatible providers and different audience receipts", async () => {
  const absent = context(
    async () => ({ ok: false, status: "error", code: "command_not_found", reason: "Absent" }) as never,
  );
  const legacy = context(async () => ({ ok: true, status: "success", value: { contractVersion: 0 } }) as never);
  const mismatched = context(
    async () =>
      ({
        ok: true,
        status: "success",
        value: {
          contractVersion: 1,
          status: "submitted",
          target: { sessionId: "session", requestId: "request", projectId: "proj-1", audiencePartition: "different" },
        },
      }) as never,
  );
  const unavailable = { code: "target_unavailable" };
  await expect(resolveAgentTarget(absent, installation)).rejects.toMatchObject(unavailable);
  await expect(resolveAgentTarget(legacy, installation)).rejects.toMatchObject(unavailable);
  await expect(resolveAgentRequest(mismatched, event, binding, "read")).rejects.toMatchObject(unavailable);
});

test("recognizes an approved agent's explicit Off result only for attempted new work", async () => {
  const off = context(
    async () =>
      ({
        ok: true,
        status: "success",
        value: { contractVersion: 1, runId: "wake", status: "skipped", target: null },
      }) as never,
  );
  await expect(resolveAgentRequest(off, event, binding, "start", "Verbatim")).rejects.toMatchObject({
    code: "agent_off",
  });
  await expect(resolveAgentRequest(off, event, binding, "read")).rejects.toMatchObject({
    code: "target_unavailable",
  });
});

test("an absent Agents command cannot prevent the owner from clearing an old binding", async () => {
  const absent = context(
    async () => ({ ok: false, status: "error", code: "command_not_found", reason: "Absent" }) as never,
  );
  const uncertain = context(
    async () => ({ ok: false, status: "error", code: "temporary_failure", reason: "Unavailable" }) as never,
  );
  await expect(fenceAgentBinding(absent, binding)).resolves.toBeUndefined();
  await expect(fenceAgentBinding(uncertain, binding)).rejects.toMatchObject({ code: "target_unavailable" });
});

test("host overload leaves the approved request recoverable", async () => {
  const overloaded = context(
    async () =>
      ({
        ok: false,
        status: "rejected",
        code: "extension_overloaded",
        reason: "Try again",
      }) as never,
  );
  // The caller keeps the request pending and backs off; the target may already have admitted it.
  await expect(resolveAgentRequest(overloaded, event, binding, "read")).rejects.toMatchObject({
    code: "extension_overloaded",
  });
  const reloading = context(
    async () =>
      ({
        ok: false,
        status: "error",
        code: "handler_threw",
        reason: "Reloading",
        error: {
          name: "ExtensionRuntimeGenerationStaleError",
          message: "Reloading",
          code: "extension_runtime_generation_stale",
        },
      }) as never,
  );
  await expect(resolveAgentRequest(reloading, event, binding, "start", "Task")).rejects.toMatchObject({
    code: "extension_runtime_generation_stale",
  });
  await expect(
    resolveAgentRequest(reloading, event, binding, "continue", "Follow-up", [], { steerIfRequestId: "request-1" }),
  ).rejects.toMatchObject({ code: "extension_runtime_generation_stale" });
});

test("Supervisor requests carry attachment refs only for new work with files", async () => {
  const params: unknown[] = [];
  const queued = context(async (_command, input) => {
    params.push(input.params);
    return {
      ok: true,
      status: "success",
      value: { contractVersion: 1, runId: "run", status: "queued", target: null },
    } as never;
  });
  const attachments = [{ file_id: "attachment-1" }];
  await resolveAgentRequest(queued, event, binding, "start", "Files", attachments);
  await resolveAgentRequest(queued, event, binding, "continue", "No files", []);
  await resolveAgentRequest(queued, event, binding, "read", undefined, attachments);
  expect(params.map((value) => (value as { attachments?: unknown }).attachments)).toEqual([
    attachments,
    undefined,
    undefined,
  ]);
  expect(params[1]).not.toHaveProperty("attachments");
});

test.each([
  true,
  false,
])("Slack sends the request guard only when Supervisor supports it (%s)", async (conditionalSteering) => {
  let sent: unknown;
  const ctx = context(async (ref, input) => {
    if (ref.id === "external-policy")
      return {
        ok: true,
        status: "success",
        value: { ...binding.agentTarget, contractVersion: 1, ...(conditionalSteering ? { conditionalSteering } : {}) },
      } as never;
    sent = input?.params;
    return { ok: true, status: "success", value: { contractVersion: 1, status: "queued", target: null } } as never;
  });
  await resolveAgentRequest(ctx, event, binding, "continue", "continue", [], { steerIfRequestId: "request-1" });
  if (conditionalSteering) expect(sent).toHaveProperty("steerIfRequestId", "request-1");
  else expect(sent).not.toHaveProperty("steerIfRequestId");
});

test("a legacy Supervisor cannot steer either alert thread into the routine's active request", async () => {
  const calls: string[] = [];
  const ctx = context(async (ref) => {
    calls.push(ref.id);
    return { ok: true, status: "success", value: { ...binding.agentTarget, contractVersion: 1 } } as never;
  });
  for (const operation of ["start", "continue"] as const) {
    await expect(
      resolveAgentRequest(
        ctx,
        { ...event, alertOccurrenceId: "a".repeat(64), threadTs: operation },
        binding,
        operation,
        "reply",
      ),
    ).rejects.toMatchObject({ code: "target_unavailable" });
  }
  expect(calls).toEqual(["external-policy", "external-policy"]);
});

test.each([
  "pending",
  "absent",
  "loaded",
  "disabled",
])("a missing receipt command during Supervisor %s", async (status) => {
  const ctx = context(
    async () => ({ ok: false, status: "error", code: "command_not_found", reason: "Reloading" }) as never,
  );
  ctx.extensions = {
    list: async () =>
      ({
        extensions:
          status === "absent" ? [] : [{ extensionId: "pstdio.agents", enabled: status !== "disabled", status }],
      }) as never,
    install: async () => {},
  };
  await expect(resolveAgentRequest(ctx, event, binding, "read")).rejects.toMatchObject({
    code: status === "disabled" ? "target_unavailable" : "extension_runtime_load_failed",
  });
});
