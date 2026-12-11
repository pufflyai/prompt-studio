import { expect, test } from "bun:test";
import type { InvocationSubject } from "@pstdio/sdk/extensions";
import { setAgentEnabled, showAgentState } from "./agent-state";
import {
  approveExternal,
  continueExternal,
  externalPolicy,
  readExternal,
  retireExternalBinding,
  startExternal,
} from "./external-targets";
import { updateIdentity } from "./profiles";
import { routineFixture } from "./routine.test-fixture";

const owner = { kind: "human", principalId: "local-owner" } as const;
const gateway = {
  kind: "automation",
  commandRef: "pstdio.channels.command.supervise",
  runId: "gateway-run",
  deviceId: "device",
} as const;

const fixture = async () => {
  const agent = await routineFixture();
  const context = (subject: InvocationSubject | null) => ({
    ...agent.ctx,
    invocation: { authority: { version: 1 as const, projectId: "test-project", deviceId: "device", subject } },
  });
  const installation = { agentId: agent.agent.id, appId: "A123", teamId: "T123", channelId: "C123" };
  const approve = () => approveExternal.run(context(owner), { ...installation, enabled: true });
  const start = () => ({
    ...installation,
    threadId: "1710000000.000001",
    bindingGeneration: 1,
    eventId: "event1",
  });
  return { ...agent, approve, context, installation, start };
};

test("approved external targets isolate Slack threads, recover admission, and reuse only their dedicated session", async () => {
  const f = await fixture();
  const { revision } = await f.approve();
  const input = { ...f.start(), revision, prompt: "  External review\r\nwith indentation.  " };
  f.loseResponse();
  await expect(startExternal.run(f.context(gateway), input)).rejects.toThrow("lost response");
  const recovered = await readExternal.run(f.context(gateway), input);
  expect(recovered.target?.sessionId).toBe("s1");
  const next = await continueExternal.run(f.context(gateway), { ...input, eventId: "event2" });
  expect(next.target?.sessionId).toBe("s1");
  const other = await startExternal.run(f.context(gateway), { ...input, threadId: "1710000000.000002" });
  expect(other.target?.sessionId).toBe("s3");
  expect(other.target?.audiencePartition).not.toBe(recovered.target?.audiencePartition);
  expect(f.inputs.map(({ target }) => target.kind)).toEqual(["new", "existing", "new"]);
  expect(f.inputs[0]?.prompt).toBe(input.prompt);
  expect(f.inputs[1]?.prompt).toBe(input.prompt);
  expect(f.inputs.every(({ precondition }) => Boolean(precondition?.revision))).toBe(true);
  const target = f.inputs[0]!.target;
  if (target.kind !== "new") throw new Error("Expected a dedicated Slack session");
  expect(target.instructions).toContain("Stay precise");
  expect(target.instructions).not.toContain(input.prompt);
});

test("rejects unverified and incompatible callers and invalidates a changed audience or approved snapshot", async () => {
  const f = await fixture();
  await expect(externalPolicy.run(f.context(owner), f.installation)).rejects.toMatchObject({
    code: "target_unavailable",
  });
  await expect(approveExternal.run(f.context(null), { ...f.installation, enabled: true })).rejects.toMatchObject({
    code: "target_unavailable",
  });
  const { revision } = await f.approve();
  const input = { ...f.start(), revision, prompt: "External review" };
  await expect(startExternal.run(f.context({ ...gateway, commandRef: "other.command" }), input)).rejects.toMatchObject({
    code: "target_unavailable",
  });
  await expect(startExternal.run(f.context(gateway), { ...input, channelId: "C456" })).rejects.toMatchObject({
    code: "target_unavailable",
  });
  await updateIdentity(f.ctx, f.agent.id, f.agent.identityRevision, "Updated identity");
  await expect(startExternal.run(f.context(gateway), input)).rejects.toMatchObject({ code: "target_unavailable" });
  expect(f.inputs).toHaveLength(0);
});

test("turning an agent off skips fresh channel wakes but preserves accepted thread receipts", async () => {
  const f = await fixture();
  const { revision } = await f.approve();
  const input = { ...f.start(), revision, prompt: "External task" };
  const admitted = await startExternal.run(f.context(gateway), input);
  const state = await showAgentState(f.ctx, f.agent.id);
  await setAgentEnabled(f.ctx, f.agent.id, false, state.revision);

  expect((await readExternal.run(f.context(gateway), input)).target?.sessionId).toBe(admitted.target?.sessionId);
  expect(await continueExternal.run(f.context(gateway), { ...input, eventId: "new-event" })).toMatchObject({
    status: "skipped",
    target: null,
  });
  expect(await startExternal.run(f.context(gateway), { ...input, threadId: "1710000000.000002" })).toMatchObject({
    status: "skipped",
    target: null,
  });
  expect(f.inputs).toHaveLength(1);
});

for (const operation of ["first", "continuation"] as const) {
  test(`revocation commits against the same durable fence as an in-flight ${operation} admission`, async () => {
    const f = await fixture();
    const { revision } = await f.approve();
    const input = { ...f.start(), revision, prompt: "External review" };
    if (operation === "continuation") await startExternal.run(f.context(gateway), input);
    const gate = Promise.withResolvers<void>();
    const enter = Promise.withResolvers<void>();
    const context = f.context(gateway);
    const paused = {
      ...context,
      sessions: {
        ...context.sessions,
        submissions: {
          ...context.sessions.submissions,
          submit: async (request: Parameters<typeof context.sessions.submissions.submit>[0]) => {
            enter.resolve();
            await gate.promise;
            const guard = request.precondition!;
            const saved = await context.storage.records.read(guard.recordId);
            if (saved.revision !== guard.revision) {
              const refusal = new Error("The saved state changed before session admission.");
              refusal.name = "SessionCreateRefused";
              throw refusal;
            }
            return context.sessions.submissions.submit(request);
          },
        },
      },
    };
    const pending =
      operation === "first"
        ? startExternal.run(paused, input)
        : continueExternal.run(paused, { ...input, eventId: "fresh-follow-up" });
    try {
      await enter.promise;
      await approveExternal.run(f.context(owner), { ...f.installation, enabled: false });
    } finally {
      gate.resolve();
    }
    await expect(pending).rejects.toMatchObject({ code: "target_unavailable" });
    expect(f.inputs).toHaveLength(operation === "first" ? 0 : 1);
  });
}

test("retiring a binding generation fences its pending wake while allowing the replacement", async () => {
  const f = await fixture();
  const { revision } = await f.approve();
  const input = { ...f.start(), revision, prompt: "External review" };
  const ctx = f.context(gateway);
  const gate = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();
  const pending = startExternal.run(
    {
      ...ctx,
      sessions: {
        ...ctx.sessions,
        submissions: {
          ...ctx.sessions.submissions,
          submit: async (request) => {
            entered.resolve();
            await gate.promise;
            const previous = request.precondition!;
            if ((await ctx.storage.records.read(previous.recordId)).revision !== previous.revision) {
              throw Object.assign(new Error("The saved state changed before session admission."), {
                name: "SessionCreateRefused",
              });
            }
            return ctx.sessions.submissions.submit(request);
          },
        },
      },
    },
    input,
  );
  try {
    await entered.promise;
    await retireExternalBinding.run(f.context(owner), { ...f.installation, revision, generation: 2 });
  } finally {
    gate.resolve();
  }
  await expect(pending).rejects.toMatchObject({ code: "target_unavailable" });
  expect(f.inputs).toEqual([]);
  const replacement = await startExternal.run(ctx, { ...input, bindingGeneration: 2 });
  expect(replacement.target?.sessionId).toBe("s1");
});
