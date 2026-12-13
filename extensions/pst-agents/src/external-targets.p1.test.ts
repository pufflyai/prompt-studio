import { expect, test } from "bun:test";
import type { InvocationSubject, NavigationTarget } from "@pstdio/sdk/extensions";
import extension from "../extension";
import { setAgentEnabled, showAgentState } from "./agent-state";
import { externalApprovalView, openExternalApproval } from "./external-approval-ui";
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
  expect(target.workspaceId).toBe(f.workspaces[0]!);
  expect(f.inputs[2]?.target).toMatchObject({ workspaceId: f.workspaces[1] });
  expect(f.workspaces).toHaveLength(2);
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

test("the verified Channels binding job can inspect and retire approval but cannot grant access or submit tasks", async () => {
  const f = await fixture();
  const { revision } = await f.approve();
  const bindingJob = f.context({ ...gateway, commandRef: "pstdio.channels.command.prepare-binding-approval" });
  expect(await externalPolicy.run(bindingJob, f.installation)).toMatchObject({ revision });
  await expect(externalPolicy.run(f.context(gateway), f.installation)).rejects.toMatchObject({
    code: "target_unavailable",
  });
  await expect(approveExternal.run(bindingJob, { ...f.installation, enabled: true })).rejects.toMatchObject({
    code: "target_unavailable",
  });
  await expect(startExternal.run(bindingJob, { ...f.start(), revision, prompt: "Do work" })).rejects.toMatchObject({
    code: "target_unavailable",
  });
  const retired = { ...f.installation, revision, generation: 2 };
  await expect(retireExternalBinding.run(f.context(gateway), retired)).rejects.toMatchObject({
    code: "target_unavailable",
  });
  expect(await retireExternalBinding.run(bindingJob, retired)).toMatchObject({ fenced: true });
  await expect(
    startExternal.run(f.context(gateway), { ...f.start(), revision, prompt: "Do work" }),
  ).rejects.toMatchObject({
    code: "target_unavailable",
  });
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

test("the project Agent keeps its Slack approval dialog alongside Activity", () => {
  expect(extension.commands?.some(({ id }) => id === "open-external-approval")).toBe(true);
  expect(extension.pages?.find(({ id }) => id === "external-approval")).toMatchObject({
    resource: { kinds: [{ id: "persistent-agent" }] },
    main: { kind: "view", view: { id: "external-approval" } },
  });
  expect(extension.pages?.find(({ id }) => id === "agent")?.main).toMatchObject({
    kind: "view",
    view: { id: "agent-activity" },
  });
});

test("the approval dialog opens the selected Agent with the guarded workbench command", async () => {
  const f = await fixture();
  const context = f.context(owner);
  const opened: NavigationTarget[] = [];
  await openExternalApproval.run(
    {
      ...context,
      navigation: {
        open: (target) => {
          opened.push(target);
        },
      },
    },
    { agentId: f.agent.id, locale: "fr-CA" },
  );
  const target = opened[0];
  expect(target).toMatchObject({
    kind: "dialog",
    resource: { id: f.agent.id },
    params: { language: "fr" },
  });
  expect(externalApprovalView.body).toMatchObject({ kind: "webview", capabilities: ["commands.execute"] });
  expect(approveExternal.requiresOwnerConfirmation).toBe(true);
});

test("retries a Slack start with the same approved workspace when transport fails before admission", async () => {
  const f = await fixture();
  const { revision } = await f.approve();
  const input = { ...f.start(), revision, prompt: "Exact Slack task" };
  const submit = f.ctx.sessions.submissions.submit;
  const observed: string[] = [];
  f.ctx.sessions.submissions.submit = async (request) => {
    if (request.target.kind !== "new") throw new Error("Expected a new Slack thread");
    observed.push(request.target.workspaceId);
    if (observed.length === 1) throw new Error("Transport failed before admission");
    return submit(request);
  };
  await expect(startExternal.run(f.context(gateway), input)).rejects.toThrow("Transport failed");
  const recovered = await startExternal.run(f.context(gateway), input);
  expect(recovered.target?.sessionId).toBe("s1");
  expect(observed).toEqual([f.workspaces[0]!, f.workspaces[0]!]);
  expect(f.workspaces).toHaveLength(1);
});

test("a failed Slack folder setup refuses the request and removes the failed folder", async () => {
  const f = await fixture();
  const { revision } = await f.approve();
  const input = { ...f.start(), revision, prompt: "Exact Slack task" };
  const removed: string[] = [];
  f.ctx.workspaces.create = async () =>
    ({ id: "failed-folder", projectId: f.ctx.projectId, setupError: "Permission denied" }) as never;
  f.ctx.workspaces.delete = async (id) => {
    removed.push(id);
    return { deleted: true } as never;
  };
  await expect(startExternal.run(f.context(gateway), input)).rejects.toMatchObject({ code: "target_unavailable" });
  expect(removed).toEqual(["failed-folder"]);
  expect(f.inputs).toHaveLength(0);
});

test("an existing provisioning workspace keeps the same Slack event pending", async () => {
  const f = await fixture();
  const { revision } = await f.approve();
  const input = { ...f.start(), revision, prompt: "Exact Slack task" };
  f.ctx.workspaces.query = async () => ({
    items: [
      {
        id: "in-flight",
        providerId: "pstdio.agents.workspace-type.agent-workspace",
        providerState: "provisioning",
        initializing: false,
        rootPath: null,
      },
    ],
    nextCursor: null,
  });
  const removed: string[] = [];
  f.ctx.workspaces.delete = async (id) => {
    removed.push(id);
    return { deleted: true } as never;
  };
  await expect(startExternal.run(f.context(gateway), input)).rejects.toThrow("still being prepared");
  expect(f.workspaces).toHaveLength(0);
  expect(removed).toEqual([]);
});

test("retires the guarded folder after definitive Slack admission refusal", async () => {
  const f = await fixture();
  const { revision } = await f.approve();
  const input = { ...f.start(), revision, prompt: "Exact Slack task" };
  const removed: string[] = [];
  let submissions = 0;
  f.ctx.sessions.submissions.submit = async (request) => {
    expect(request.preconditions).toHaveLength(1);
    submissions++;
    const error = new Error("The runtime is unavailable");
    error.name = "SessionCreateRefused";
    throw error;
  };
  f.ctx.workspaces.delete = async (id) => {
    removed.push(id);
    return { deleted: true } as never;
  };
  await expect(startExternal.run(f.context(gateway), input)).rejects.toThrow("runtime is unavailable");
  await expect(startExternal.run(f.context(gateway), input)).rejects.toMatchObject({ code: "target_unavailable" });
  expect(removed).toEqual(f.workspaces);
  expect(submissions).toBe(1);
});

test("an accepted Slack receipt wins a competing admission refusal", async () => {
  const f = await fixture();
  const { revision } = await f.approve();
  const input = { ...f.start(), revision, prompt: "Exact Slack task" };
  const submit = f.ctx.sessions.submissions.submit;
  const removed: string[] = [];
  f.ctx.sessions.submissions.submit = async (request) => {
    await submit(request);
    const error = new Error("A competing attempt was refused");
    error.name = "SessionCreateRefused";
    throw error;
  };
  f.ctx.workspaces.delete = async (id) => {
    removed.push(id);
    return { deleted: true } as never;
  };
  await expect(startExternal.run(f.context(gateway), input)).resolves.toMatchObject({
    target: { sessionId: "s1", requestId: "r1" },
  });
  expect(removed).toEqual([]);
  expect(f.inputs).toHaveLength(1);
});
