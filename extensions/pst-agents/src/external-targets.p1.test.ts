import { expect, test } from "bun:test";
import type { InvocationSubject, NavigationTarget } from "@pstdio/sdk/extensions";
import extension from "../extension";
import { setAgentEnabled, showAgentState } from "./agent-state";
import { listChannels } from "./channel-management";
import { externalApprovalView, openExternalApproval } from "./external-approval-ui";
import { policyAddress } from "./external-policy";
import {
  approveExternal,
  continueExternal,
  externalPolicy,
  readExternal,
  retireExternalBinding,
  startExternal,
} from "./external-targets";
import { channelApprovalIndex } from "./indexes";
import { applyMemory } from "./memory";
import { configureAgent, loadAgent, updateIdentity } from "./profiles";
import { routineFixture } from "./routine.test-fixture";
import { createRoutine, dispatchOccurrence, reconcileRoutine } from "./routines";
import { saveRecords } from "./storage";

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

test("new Slack threads use the harness selected after channel approval", async () => {
  const f = await fixture();
  const { revision } = await f.approve();
  const harness = { harnessId: "pstdio.harness-copilot.harness.copilot", model: "new-model" };
  await configureAgent(f.ctx, { agentId: f.agent.id, expectedRevision: f.agent.configRevision, harness });
  await startExternal.run(f.context(gateway), { ...f.start(), revision, prompt: "Review" });
  expect(f.inputs[0]?.target).toMatchObject({ kind: "new", harness, workspaceId: f.workspaces[0] });
});

test("approved Slack requests stay on the assigned device without an account lookup", async () => {
  const f = await fixture();
  f.ctx.account.projectSyncStatus = async () => {
    throw new Error("account unavailable");
  };
  await updateIdentity(f.ctx, f.agent.id, f.agent.identityRevision, "Updated instructions");
  const { revision } = await f.approve();
  const input = { ...f.start(), revision, prompt: "External review" };
  expect((await startExternal.run(f.context(gateway), input)).target?.sessionId).toBe("s1");
  f.ctx.workspaces.getDevice = async () => ({ deviceId: "other", deviceName: "Other" });
  await expect(continueExternal.run(f.context(gateway), { ...input, eventId: "event2" })).rejects.toThrow();
  expect(f.inputs).toHaveLength(1);
});

test("rejects unverified and incompatible callers and a changed audience", async () => {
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
  expect(f.inputs).toHaveLength(0);
});

const editSupervisor = async (f: Awaited<ReturnType<typeof fixture>>) => {
  const identity = await updateIdentity(f.ctx, f.agent.id, f.agent.identityRevision, "Updated identity");
  const memory = await applyMemory(f.ctx.storage, f.agent.id, f.agent.memoryRevision, [
    { kind: "add", entryId: "fact", content: "Prefers short replies", provenance: [{ kind: "user-authored" }] },
  ]);
  await configureAgent(f.ctx, {
    agentId: f.agent.id,
    expectedRevision: f.agent.configRevision,
    name: f.agent.name,
    harness: { ...f.agent.harness, model: "different-model" },
  });
  return { identityRevision: identity.revision, memoryRevision: memory.revision };
};

const listedChannels = async (f: Awaited<ReturnType<typeof fixture>>) => {
  await f.ctx.storage.records.defineIndexes([channelApprovalIndex]);
  const { items } = await listChannels.run(f.ctx, { agentId: f.agent.id });
  return items.map(({ enabled, stale, revision }) => ({ enabled, stale, revision }));
};

const captureWorkspaceParams = (f: Awaited<ReturnType<typeof fixture>>) => {
  const params: unknown[] = [];
  const create = f.ctx.workspaces.create;
  f.ctx.workspaces.create = async (input) => {
    params.push(input.params);
    return create(input);
  };
  return params;
};

test("editing Instructions, memory and configuration keeps an approved channel working", async () => {
  const f = await fixture();
  const { revision } = await f.approve();
  const input = { ...f.start(), revision, prompt: "Before the edit" };
  const first = await startExternal.run(f.context(gateway), input);
  const params = captureWorkspaceParams(f);
  const current = await editSupervisor(f);
  const bindingJob = f.context({ ...gateway, commandRef: "pstdio.channels.command.prepare-binding-approval" });

  expect(await externalPolicy.run(bindingJob, f.installation)).toMatchObject({ revision });
  expect((await readExternal.run(f.context(gateway), input)).target?.sessionId).toBe(first.target?.sessionId);
  expect(await continueExternal.run(f.context(gateway), { ...input, eventId: "event2" })).toMatchObject({
    status: "submitted",
    target: { sessionId: first.target?.sessionId },
  });
  const next = { ...input, threadId: "1710000000.000002", eventId: "event3", prompt: "After the edit" };
  const fresh = await startExternal.run(f.context(gateway), next);
  expect(fresh).toMatchObject({ status: "submitted", target: { sessionId: "s3" } });
  expect((await readExternal.run(f.context(gateway), next)).target?.sessionId).toBe("s3");
  expect(f.inputs.map(({ target }) => target.kind)).toEqual(["new", "existing", "new"]);
  expect(params).toEqual([{ agentId: f.agent.id, ...current }]);
  expect(await listedChannels(f)).toEqual([{ enabled: true, stale: false, revision }]);
});

test("an edit between folder setup and admission retries the new thread with current Instructions and memory", async () => {
  const f = await fixture();
  const { revision } = await f.approve();
  const input = { ...f.start(), revision, prompt: "Edited during admission" };
  const params = captureWorkspaceParams(f);
  const removed: string[] = [];
  f.ctx.workspaces.delete = async (id) => {
    removed.push(id);
    return { deleted: true } as never;
  };
  const submit = f.ctx.sessions.submissions.submit;
  let edited: Awaited<ReturnType<typeof updateIdentity>> | undefined;
  f.ctx.sessions.submissions.submit = async (request) => {
    edited ??= await updateIdentity(f.ctx, f.agent.id, f.agent.identityRevision, "Edited instructions");
    return submit(request);
  };
  expect(await startExternal.run(f.context(gateway), input)).toMatchObject({ status: "queued", target: null });
  expect(f.inputs).toHaveLength(0);

  const retried = await startExternal.run(f.context(gateway), input);
  expect(retried).toMatchObject({ status: "submitted", target: { sessionId: "s1" } });
  expect(params).toEqual([
    { agentId: f.agent.id, identityRevision: f.agent.identityRevision, memoryRevision: f.agent.memoryRevision },
    { agentId: f.agent.id, identityRevision: edited?.revision, memoryRevision: f.agent.memoryRevision },
  ]);
  expect(f.inputs[0]?.target).toMatchObject({ kind: "new", workspaceId: f.workspaces[1] });
  expect(removed).toEqual([f.workspaces[0]!]);
});

test("overlapping starts across an edit admit only the folder for current Instructions", async () => {
  const f = await fixture();
  const { revision } = await f.approve();
  const input = { ...f.start(), revision, prompt: "Overlapping attempts" };
  const params = captureWorkspaceParams(f);
  const removed: string[] = [];
  f.ctx.workspaces.delete = async (id) => {
    removed.push(id);
    return { deleted: true } as never;
  };
  const create = f.ctx.workspaces.create;
  const gates = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const entered = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  let calls = 0;
  f.ctx.workspaces.create = async (request) => {
    const index = calls++;
    if (index < 2) {
      entered[index]!.resolve();
      await gates[index]!.promise;
    }
    return create(request);
  };

  const older = startExternal.run(f.context(gateway), input);
  await entered[0]!.promise;
  const edited = await updateIdentity(f.ctx, f.agent.id, f.agent.identityRevision, "Edited instructions");
  const newer = startExternal.run(f.context(gateway), input);
  await entered[1]!.promise;
  gates[0]!.resolve();
  expect(await older).toMatchObject({ status: "queued", target: null });
  gates[1]!.resolve();
  expect(await newer).toMatchObject({ status: "submitted", target: { sessionId: "s1" } });

  const current = { agentId: f.agent.id, identityRevision: edited.revision, memoryRevision: f.agent.memoryRevision };
  expect(params[1]).toEqual(current);
  expect(f.inputs).toHaveLength(1);
  expect(f.inputs[0]?.target).toMatchObject({ kind: "new", workspaceId: f.workspaces[1] });
  expect(removed).toEqual([f.workspaces[0]!]);
});

test("a folder still being prepared is replaced after an edit", async () => {
  const f = await fixture();
  const { revision } = await f.approve();
  const input = { ...f.start(), revision, prompt: "Prepared slowly" };
  const params = captureWorkspaceParams(f);
  const removed: string[] = [];
  f.ctx.workspaces.delete = async (id) => {
    removed.push(id);
    return { deleted: true } as never;
  };
  const create = f.ctx.workspaces.create;
  let first = true;
  f.ctx.workspaces.create = async (request) => {
    if (!first) return create(request);
    first = false;
    params.push(request.params);
    return { id: "preparing", providerState: "provisioning", rootPath: null } as never;
  };
  await expect(startExternal.run(f.context(gateway), input)).rejects.toThrow("still being prepared");
  const edited = await updateIdentity(f.ctx, f.agent.id, f.agent.identityRevision, "Edited instructions");

  expect(await startExternal.run(f.context(gateway), input)).toMatchObject({ status: "submitted" });
  expect(params[1]).toEqual({
    agentId: f.agent.id,
    identityRevision: edited.revision,
    memoryRevision: f.agent.memoryRevision,
  });
  expect(f.inputs[0]?.target).toMatchObject({ kind: "new", workspaceId: f.workspaces[0] });
  expect(removed).toEqual(["preparing"]);
});

// Like the host, reuse a saved key only for the same request and refuse a different one.
const checkFingerprints = (f: Awaited<ReturnType<typeof fixture>>) => {
  const submit = f.ctx.sessions.submissions.submit;
  const fingerprint = ({ prompt, target, attachments }: Parameters<typeof submit>[0]) =>
    JSON.stringify([prompt, target, attachments]);
  const paused = { entered: Promise.withResolvers<void>(), gate: Promise.withResolvers<void>(), armed: true };
  f.ctx.sessions.submissions.submit = async (request) => {
    if (paused.armed) {
      paused.armed = false;
      paused.entered.resolve();
      await paused.gate.promise;
    }
    const saved = f.inputs.find(({ key }) => key === request.key);
    if (saved && fingerprint(saved) !== fingerprint(request)) throw new Error("idempotency_conflict");
    return submit(request);
  };
  return paused;
};

test("a late superseded start recovers the receipt admitted with current Instructions", async () => {
  const f = await fixture();
  const { revision } = await f.approve();
  const input = { ...f.start(), revision, prompt: "Late attempt" };
  const paused = checkFingerprints(f);
  const older = startExternal.run(f.context(gateway), input);
  await paused.entered.promise;
  await updateIdentity(f.ctx, f.agent.id, f.agent.identityRevision, "Edited instructions");
  f.loseResponse();
  await expect(startExternal.run(f.context(gateway), input)).rejects.toThrow("lost response");
  paused.gate.resolve();

  expect(await older).toMatchObject({ status: "submitted", target: { sessionId: "s1" } });
  expect(f.inputs).toHaveLength(1);
  expect(f.inputs[0]?.target).toMatchObject({ kind: "new", workspaceId: f.workspaces[1] });
  expect((await readExternal.run(f.context(gateway), input)).target?.sessionId).toBe("s1");
});

test("a conflicting start for the same event without a newer Supervisor stays a conflict", async () => {
  const f = await fixture();
  const { revision } = await f.approve();
  const input = { ...f.start(), revision, prompt: "First wording" };
  const paused = checkFingerprints(f);
  const older = startExternal.run(f.context(gateway), input);
  await paused.entered.promise;
  await startExternal.run(f.context(gateway), { ...input, prompt: "Different wording" });
  paused.gate.resolve();
  await expect(older).rejects.toThrow("idempotency_conflict");
  expect(f.inputs).toHaveLength(1);
});

test("a folder recovered after a lost create response is replaced after an edit", async () => {
  const f = await fixture();
  const { revision } = await f.approve();
  const input = { ...f.start(), revision, prompt: "Lost create" };
  const removed: string[] = [];
  f.ctx.workspaces.delete = async (id) => {
    removed.push(id);
    return { deleted: true } as never;
  };
  const lost = {
    id: "lost-create",
    providerId: "pstdio.agents.workspace-type.agent-workspace",
    providerState: "provisioning",
    initializing: false,
    rootPath: null,
  };
  let discoverable = false;
  f.ctx.workspaces.query = async () => ({ items: discoverable ? [lost] : [], nextCursor: null }) as never;
  const create = f.ctx.workspaces.create;
  f.ctx.workspaces.create = async () => {
    discoverable = true;
    throw new Error("lost create response");
  };
  await expect(startExternal.run(f.context(gateway), input)).rejects.toThrow("still being prepared");
  await updateIdentity(f.ctx, f.agent.id, f.agent.identityRevision, "Edited instructions");
  discoverable = false;
  f.ctx.workspaces.create = create;

  expect(await startExternal.run(f.context(gateway), input)).toMatchObject({ status: "submitted" });
  expect(f.inputs[0]?.target).toMatchObject({ kind: "new", workspaceId: f.workspaces[0] });
  expect(removed).toEqual(["lost-create"]);
});

test("an approval saved with pinned Supervisor revisions keeps working after an upgrade", async () => {
  const f = await fixture();
  const { revision } = await f.approve();
  const address = await policyAddress(f.context(owner), f.installation);
  const saved = await f.ctx.storage.records.read(address);
  // Approvals from earlier versions stored the revisions they were granted against.
  await saveRecords(f.ctx.storage, [
    {
      recordId: address,
      expectedRevision: saved.revision,
      replace: {
        ...(saved.value as object),
        configRevision: "old-config",
        identityRevision: "old-identity",
        memoryRevision: "old-memory",
      },
    },
  ]);
  const params = captureWorkspaceParams(f);
  const bindingJob = f.context({ ...gateway, commandRef: "pstdio.channels.command.prepare-binding-approval" });
  expect(await externalPolicy.run(bindingJob, f.installation)).toMatchObject({ revision });
  const input = { ...f.start(), revision, prompt: "After the upgrade" };
  expect(await startExternal.run(f.context(gateway), input)).toMatchObject({ status: "submitted" });
  const { agent } = await loadAgent(f.ctx.storage, f.agent.id);
  expect(params).toEqual([
    { agentId: agent.id, identityRevision: agent.identityRevision, memoryRevision: agent.memoryRevision },
  ]);
  expect(await listedChannels(f)).toEqual([{ enabled: true, stale: false, revision }]);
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

test("a reply to a routine alert resumes that run’s session, including after a lost response", async () => {
  const f = await fixture();
  const { revision } = await f.approve();
  const routine = await createRoutine(f.ctx, {
    agentId: f.agent.id,
    time: "09:00",
    timezone: "UTC",
    prompt: "Check the release",
  });
  const occurrence = await dispatchOccurrence(f.ctx, routine.id, "2026-12-11T09:00:00.000Z", { manual: true });
  const receipt = [...f.receipts.values()][0]!;
  receipt.status = "completed";
  receipt.exitCause = "completed";
  await reconcileRoutine(f.ctx, routine.id);
  const input = { ...f.start(), revision, prompt: "Yes, prioritize it." };
  const ctx = f.context(gateway);
  const fromAlert = { ...input, alertOccurrenceId: occurrence.id };
  f.loseResponse();
  await expect(startExternal.run(ctx, fromAlert)).rejects.toThrow("lost response");
  expect((await readExternal.run(ctx, input)).target?.sessionId).toBe(receipt.sessionId);
  expect((await continueExternal.run(ctx, { ...input, eventId: "event2" })).target?.sessionId).toBe(receipt.sessionId);
  expect(f.inputs.map(({ target }) => target.kind)).toEqual(["new", "existing", "existing"]);
  const unknown = { ...fromAlert, threadId: "1710000000.000002", alertOccurrenceId: "f".repeat(64) };
  await expect(startExternal.run(ctx, unknown)).rejects.toMatchObject({ code: "target_unavailable" });
  expect(f.inputs).toHaveLength(3);
});
