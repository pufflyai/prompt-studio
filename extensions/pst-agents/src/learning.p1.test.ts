import { describe, expect, test } from "bun:test";
import type { RestrictedSessionsApi, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { setAgentEnabled } from "./agent-state";
import { activityList } from "./agent-ui";
import { memoryApply } from "./commands";
import { agentIndex, memoryIndex, runIndex } from "./indexes";
import { admitLearning, decideLearning, processLearning } from "./learning";
import { learningCompletionHook, learningDispatch } from "./learning-automation";
import { learningApproveCommand, learningRejectCommand } from "./learning-commands";
import { collectLearning } from "./learning-retention";
import { policyView } from "./learning-settings";
import { configureLearning, learningIndex, readLearning, readPolicy } from "./learning-storage";
import { reviewTargetPageActionValue, reviewTargetSelectionValue } from "./learning-targets";
import { proposalView } from "./learning-views";
import { applyMemory, readMemory } from "./memory";
import { createAgent, loadAgent } from "./profiles";
import { memoryKey } from "./storage";

async function fixture() {
  const storage = createMemoryStorage();
  await storage.records.defineIndexes([agentIndex, memoryIndex, runIndex, learningIndex]);
  const submissions: unknown[] = [];
  const admittedKeys = new Set<string>();
  const cancelled: string[] = [];
  let output = JSON.stringify({
    reason: "Keep the verified rule",
    operations: [{ kind: "add", entryId: "fact", content: "Use public APIs", sourceMessageIds: ["message-1"] }],
  });
  let successful = true;
  let capability = true;
  let targetVersion = 1;
  const reviewTarget = () => ({
    contractVersion: 1 as const,
    id: `qualified-v1:fixture-${targetVersion}`,
    label: "Owner-approved local review fixture",
    harness: { harnessId: "review-only", model: "exact-review-model", params: { thinking: "off" } },
  });
  let triggerKind = "manual";
  let sourceCreatedAt = new Date().toISOString();
  let sourceLearningPolicyRevision: string | undefined;
  let beforeSubmit: (() => Promise<void>) | undefined;
  let beforeCapability: (() => Promise<void>) | undefined;
  const receipt: SessionSubmissionReceipt = {
    key: "review",
    projectId: "project",
    deviceId: "device",
    sessionId: "review-session",
    requestId: "review-request",
    status: "completed",
    assistantMessageIds: ["review-message"],
    exitCause: "completed",
  };
  const restricted: RestrictedSessionsApi = {
    qualifiedTarget: async ({ harnessId }) => (capability && harnessId === "review-only" ? reviewTarget() : null),
    qualifiedTargets: async () => ({ items: capability ? [reviewTarget()] : [], nextCursor: null }),
    capability: async () => {
      await beforeCapability?.();
      return { contractVersion: 1, supported: capability };
    },
    source: async ({ sessionId, requestId }) => ({
      projectId: "project",
      deviceId: "device",
      sessionId,
      requestId,
      messages: [{ id: "message-1", text: "Use public APIs" }],
    }),
    submit: async (input) => {
      await beforeSubmit?.();
      if (input.qualifiedTargetId !== reviewTarget().id) throw new Error("restricted_target_changed");
      if (input.precondition) {
        const current = await storage.records.read(input.precondition.recordId);
        if (current.revision !== input.precondition.revision) throw new Error("saved state changed");
      }
      submissions.push(input);
      admittedKeys.add(input.key);
      return { ...receipt, key: input.key };
    },
    get: async ({ key }) => (admittedKeys.has(key) ? { ...receipt, key } : null),
    output: async ({ key }) => ({ receipt: { ...receipt, key }, text: output }),
    cancel: async ({ key }) => {
      cancelled.push(key);
    },
  };
  const projectWorkspace = { id: "workspace", projectId: "project", rootPath: "/fixture" };
  const ctx = makeCommandContext({
    projectId: "project",
    storage,
    params: {},
    overrides: {
      extensionId: "pstdio.agents",
      invocation: {
        authority: {
          version: 1,
          projectId: "project",
          deviceId: "device",
          subject: { kind: "human", principalId: "fixture-owner" },
        },
      },
      account: { projectSyncStatus: async () => ({ state: "local", offlineReady: true }) },
      workspaces: {
        get: async () => projectWorkspace,
        getDefault: async () => projectWorkspace,
        getCapacity: async () => ({ deviceId: "device", deviceName: "Fixture", activeCount: 0, limit: null }),
      },
      sessions: { restricted },
      automation: { enqueue: async () => ({}) as never },
      commands: {
        execute: async () =>
          ({
            ok: true,
            status: "success",
            value: {
              id: "foreground",
              projectId: "project",
              agentId: agent.id,
              createdAt: sourceCreatedAt,
              harness: "pstdio.harness-open-code.harness.opencode",
              workspaceId: "workspace",
              configRevision: agent.configRevision,
              identityRevision: agent.identityRevision,
              memoryRevision: agent.memoryRevision,
              learningPolicyRevision: sourceLearningPolicyRevision,
              triggerKind,
              status: "submitted",
              sessionId: "source-session",
              requestId: "source-request",
              deviceId: "device",
              requestStatus: "completed",
              exitCause: successful ? "completed" : "unknown",
            },
          }) as never,
      },
    },
  });
  const agent = await createAgent(ctx, {
    name: "Fixture",
    identity: "Owner identity",
    harness: { harnessId: "pstdio.harness-open-code.harness.opencode" },
    workspaceId: "workspace",
  });
  return {
    ctx,
    agent,
    submissions,
    cancelled,
    reviewTarget,
    changeReviewTarget: () => {
      targetVersion++;
    },
    setOutput: (text: string) => {
      output = text;
    },
    setSuccessful: (value: boolean) => {
      successful = value;
    },
    setSourceCreatedAt: (value: string) => {
      sourceCreatedAt = value;
    },
    setTrigger: (value: string) => {
      triggerKind = value;
    },
    setCapability: (value: boolean) => {
      capability = value;
    },
    setReviewStatus: (status: SessionSubmissionReceipt["status"]) => {
      receipt.status = status;
    },
    setEnabled: async (enabled: boolean) =>
      setAgentEnabled(ctx, agent.id, enabled, (await loadAgent(storage, agent.id)).record.revision),
    setBeforeCapability: (fn: () => Promise<void>) => {
      beforeCapability = fn;
    },
    setBeforeSubmit: (fn?: () => Promise<void>) => {
      beforeSubmit = fn;
    },
    setSourceLearningPolicyRevision: (revision: string) => {
      sourceLearningPolicyRevision = revision;
    },
    enable: async (maxReviewsPerDay = 10) => {
      const policy = await configureLearning(ctx, {
        agentId: agent.id,
        expectedRevision: (await readPolicy(ctx, agent.id)).revision,
        enabled: true,
        maxReviewsPerDay,
        reviewHarnessId: "review-only",
        reviewTargetId: reviewTarget().id,
      });
      sourceLearningPolicyRevision = policy.revision;
      return policy;
    },
  };
}

describe("explicit review executor consent", () => {
  test("requires explicit qualified review selection before enablement", async () => {
    const f = await fixture();
    await expect(
      configureLearning(f.ctx, { agentId: f.agent.id, expectedRevision: "off", enabled: true, maxReviewsPerDay: 10 }),
    ).rejects.toThrow("Choose a qualified review executor");
    expect((await readPolicy(f.ctx, f.agent.id)).enabled).toBe(false);
    expect(f.submissions).toHaveLength(0);
  });
  test("uses the explicitly selected separate review executor without changing the ordinary Agent", async () => {
    const f = await fixture();
    await f.enable();
    const policy = await readPolicy(f.ctx, f.agent.id);
    expect(policy.reviewHarness).toEqual(f.reviewTarget());
    const review = await admitLearning(f.ctx, "foreground");
    expect(review?.reviewHarness).toEqual(f.reviewTarget());
    await processLearning(f.ctx, review!.id);
    expect(f.submissions).toEqual([
      expect.objectContaining({ harness: f.reviewTarget().harness, qualifiedTargetId: f.reviewTarget().id }),
    ]);
    expect((await loadAgent(f.ctx.storage, f.agent.id)).agent.harness).toEqual({
      harnessId: "pstdio.harness-open-code.harness.opencode",
    });
  });
  test("a changed review destination requires a new owner selection and cannot debit or infer", async () => {
    const f = await fixture();
    await f.enable();
    f.changeReviewTarget();
    const review = await admitLearning(f.ctx, "foreground");
    expect(review?.state).toBe("skipped");
    expect((await readPolicy(f.ctx, f.agent.id)).used).toBe(0);
    expect(f.submissions).toHaveLength(0);
  });
  test("an enabled legacy policy without explicit review consent cannot use the ordinary harness", async () => {
    const f = await fixture();
    await f.ctx.storage.records.commit({
      operationId: "legacy-policy",
      edits: [
        {
          recordId: f.ctx.storage.records.id(`learning-policy:${f.agent.id}`),
          replace: { agentId: f.agent.id, revision: "legacy", enabled: true, maxReviewsPerDay: 10, day: "", used: 0 },
        },
      ],
    });
    f.setBeforeCapability(async () => {
      throw new Error("Ordinary harness capability must not be used.");
    });
    f.setSourceLearningPolicyRevision("legacy");
    expect((await admitLearning(f.ctx, "foreground"))?.state).toBe("skipped");
    expect((await readPolicy(f.ctx, f.agent.id)).used).toBe(0);
    expect(f.submissions).toHaveLength(0);
  });
  test("target changes after review admission prevent source reads and native submission", async () => {
    const f = await fixture();
    await f.enable();
    const review = await admitLearning(f.ctx, "foreground");
    let reads = 0;
    f.ctx.sessions.restricted!.source = async () => {
      reads++;
      throw new Error("No source read after target change.");
    };
    f.changeReviewTarget();
    expect((await processLearning(f.ctx, review!.id)).state).toBe("failed");
    expect(reads).toBe(0);
    expect(f.submissions).toHaveLength(0);
  });
  test("changing the selected executor does not opt previous tasks in to automatic review", async () => {
    const f = await fixture();
    const previous = await f.enable();
    f.changeReviewTarget();
    await f.enable();
    f.setSourceLearningPolicyRevision(previous.revision);
    expect(await admitLearning(f.ctx, "foreground")).toBeNull();
    expect((await readPolicy(f.ctx, f.agent.id)).used).toBe(0);
    expect(f.submissions).toHaveLength(0);
  });
  test("changing learning settings cancels only reviews under the superseded policy", async () => {
    const f = await fixture();
    await f.enable();
    const previous = await admitLearning(f.ctx, "foreground");
    const query = f.ctx.storage.records.query;
    let newReviewId: string | undefined;
    f.ctx.storage.records.query = async (input) => {
      if (input.index === learningIndex.name && !newReviewId) {
        const review = await admitLearning(f.ctx, "foreground", { mode: "reflect", key: "after-policy-change" });
        newReviewId = review!.id;
      }
      return query(input);
    };
    await f.enable();
    expect((await readLearning(f.ctx, previous!.id)).review.state).toBe("cancelled");
    expect((await readLearning(f.ctx, newReviewId!)).review.state).toBe("queued");
  });
  test("queued automatic reviews without source opt-in do not read transcripts or start inference", async () => {
    const f = await fixture();
    await f.enable();
    const review = await admitLearning(f.ctx, "foreground");
    f.setSourceLearningPolicyRevision("older-policy");
    let reads = 0;
    f.ctx.sessions.restricted!.source = async () => {
      reads++;
      throw new Error("This review has no source consent.");
    };
    expect((await processLearning(f.ctx, review!.id)).state).toBe("cancelled");
    expect(reads).toBe(0);
    expect(f.submissions).toHaveLength(0);
  });
  test("disabling a queued review during executor lookup prevents reading its source", async () => {
    const f = await fixture();
    const policy = await f.enable();
    const review = await admitLearning(f.ctx, "foreground");
    const reached = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    let reads = 0;
    f.setBeforeCapability(async () => {
      reached.resolve();
      await resume.promise;
    });
    f.ctx.sessions.restricted!.source = async () => {
      reads++;
      throw new Error("This review was cancelled.");
    };
    const processing = processLearning(f.ctx, review!.id);
    await reached.promise;
    try {
      await configureLearning(f.ctx, {
        agentId: f.agent.id,
        expectedRevision: policy.revision,
        enabled: false,
        maxReviewsPerDay: 10,
      });
    } finally {
      resume.resolve();
    }
    expect((await processing).state).toBe("cancelled");
    expect(reads).toBe(0);
    expect(f.submissions).toHaveLength(0);
  });
  test("accepted review recovery and approval survive Off and unavailable current target", async () => {
    const f = await fixture();
    await f.enable();
    const review = await admitLearning(f.ctx, "foreground");
    const submit = f.ctx.sessions.restricted!.submit;
    f.ctx.sessions.restricted!.submit = async (input) => {
      await submit(input);
      throw new Error("Lost admission response");
    };
    expect((await processLearning(f.ctx, review!.id)).state).toBe("running");
    await f.setEnabled(false);
    f.changeReviewTarget();
    f.setCapability(false);
    const pending = await processLearning(f.ctx, review!.id);
    expect(pending.state).toBe("pending");
    expect(pending.reviewHarness?.id).toBe("qualified-v1:fixture-1");
    await decideLearning(f.ctx, {
      proposalId: pending.id,
      expectedRevision: pending.revision,
      expectedMemoryRevision: pending.memoryRevision,
      decision: "approve",
    });
    expect((await readMemory(f.ctx.storage, f.agent.id)).entries[0]?.content).toBe("Use public APIs");
    expect((await loadAgent(f.ctx.storage, f.agent.id)).agent.enabled).toBe(false);
    expect(f.submissions).toHaveLength(1);
  });
  test("disabling learning remains possible when its saved executor is unavailable", async () => {
    const f = await fixture();
    await f.enable();
    const review = await admitLearning(f.ctx, "foreground");
    f.setCapability(false);
    const policy = await readPolicy(f.ctx, f.agent.id);
    const off = await configureLearning(f.ctx, {
      agentId: f.agent.id,
      expectedRevision: policy.revision,
      enabled: false,
      maxReviewsPerDay: 10,
      reviewHarnessId: "review-only",
      reviewTargetId: f.reviewTarget().id,
    });
    expect(off.enabled).toBe(false);
    expect(off.reviewHarness).toEqual(policy.reviewHarness);
    expect((await readLearning(f.ctx, review!.id)).review.state).toBe("cancelled");
    expect(f.submissions).toHaveLength(0);
  });
});

describe("approval-only learning", () => {
  test("the ordinary memory command cannot assign approved learning provenance", async () => {
    const f = await fixture();
    await expect(
      memoryApply.run(f.ctx, {
        agentId: f.agent.id,
        expectedRevision: f.agent.memoryRevision,
        operations: [
          {
            kind: "add",
            entryId: "unreviewed",
            content: "An unapproved claim",
            provenance: [{ kind: "approved-learning" }],
          },
        ],
      }),
    ).rejects.toThrow("Learning provenance requires an approved proposal");
    expect(await readMemory(f.ctx.storage, f.agent.id)).toMatchObject({
      entries: [],
      revision: f.agent.memoryRevision,
    });
  });
  test("starts off and fails closed before source or model work on an unqualified host", async () => {
    const f = await fixture();
    expect((await readPolicy(f.ctx, f.agent.id)).enabled).toBe(false);
    expect(await admitLearning(f.ctx, "foreground")).toBeNull();
    await f.enable();
    f.setCapability(false);
    const review = await admitLearning(f.ctx, "foreground");
    expect(review?.state).toBe("skipped");
    expect(f.submissions).toHaveLength(0);
    expect((await readPolicy(f.ctx, f.agent.id)).used).toBe(0);
  });
  test("admits one exact successful foreground request, reserves one budget slot, and only applies after approval", async () => {
    const f = await fixture();
    await f.enable();
    const review = await admitLearning(f.ctx, "foreground");
    expect(review?.state).toBe("queued");
    expect((await admitLearning(f.ctx, "foreground"))?.id).toBe(review?.id);
    expect((await readPolicy(f.ctx, f.agent.id)).used).toBe(1);
    await processLearning(f.ctx, review!.id);
    const pending = await readLearning(f.ctx, review!.id);
    expect(pending.review.state).toBe("pending");
    expect((await readMemory(f.ctx.storage, f.agent.id)).markdown).toBe("");
    await decideLearning(f.ctx, {
      proposalId: review!.id,
      expectedRevision: pending.review.revision,
      expectedMemoryRevision: f.agent.memoryRevision,
      decision: "approve",
    });
    const memory = await readMemory(f.ctx.storage, f.agent.id);
    expect(memory.markdown).toBe("Use public APIs");
    expect(memory.entries[0]?.provenance).toEqual([
      { kind: "approved-learning", sessionId: "source-session", requestId: "source-request", messageId: "message-1" },
    ]);
    expect((await loadAgent(f.ctx.storage, f.agent.id)).agent.identityRevision).toBe(f.agent.identityRevision);
  });
  test("refuses unknown terminal causes, recursion and exhausted budgets", async () => {
    const f = await fixture();
    await f.enable(1);
    f.setSuccessful(false);
    expect(await admitLearning(f.ctx, "foreground")).toBeNull();
    f.setSuccessful(true);
    f.setTrigger("learning");
    expect(await admitLearning(f.ctx, "foreground")).toBeNull();
    f.setTrigger("manual");
    await admitLearning(f.ctx, "foreground");
    expect((await admitLearning(f.ctx, "foreground", { key: "another", mode: "reflect" }))?.reason).toContain("budget");
    expect(f.submissions).toHaveLength(0);
  });
  test("rejects stale approvals without changing the proposal or published memory", async () => {
    const f = await fixture();
    await f.enable();
    const r = await admitLearning(f.ctx, "foreground");
    await processLearning(f.ctx, r!.id);
    const p = (await readLearning(f.ctx, r!.id)).review;
    await applyMemory(f.ctx.storage, f.agent.id, f.agent.memoryRevision, [
      { kind: "add", entryId: "owner", content: "Owner edit", provenance: [{ kind: "user-authored" }] },
    ]);
    await expect(
      decideLearning(f.ctx, {
        proposalId: p.id,
        expectedRevision: p.revision,
        expectedMemoryRevision: p.memoryRevision,
        decision: "approve",
      }),
    ).rejects.toThrow();
    expect((await readLearning(f.ctx, p.id)).review.state).toBe("pending");
    expect((await readMemory(f.ctx.storage, f.agent.id)).markdown).toBe("Owner edit");
  });
  test("disable fences a queued review and a late submission result", async () => {
    const f = await fixture();
    await f.enable();
    const r = await admitLearning(f.ctx, "foreground");
    f.setBeforeSubmit(async () => {
      const p = await readPolicy(f.ctx, f.agent.id);
      await configureLearning(f.ctx, {
        agentId: f.agent.id,
        expectedRevision: p.revision,
        enabled: false,
        maxReviewsPerDay: 10,
      });
    });
    await processLearning(f.ctx, r!.id);
    expect((await readLearning(f.ctx, r!.id)).review.state).toBe("cancelled");
    expect(f.cancelled).toContain(`learning:${r!.id}`);
    expect((await readMemory(f.ctx.storage, f.agent.id)).markdown).toBe("");
  });
  test.each([
    { reason: "invalid", operations: [{ kind: "identity", content: "Overwrite SOUL.md" }] },
    {
      reason: "forged source",
      operations: [{ kind: "add", entryId: "x", content: "Fact", sourceMessageIds: ["another-request"] }],
    },
    {
      reason: "oversized memory",
      operations: [{ kind: "add", entryId: "x", content: "x".repeat(2201), sourceMessageIds: ["message-1"] }],
    },
    {
      reason: "secret",
      operations: [
        { kind: "add", entryId: "x", content: "-----BEGIN PRIVATE KEY-----", sourceMessageIds: ["message-1"] },
      ],
    },
  ])("rejects invalid candidates before published memory changes: $reason", async (candidate) => {
    const f = await fixture();
    await f.enable();
    f.setOutput(JSON.stringify(candidate));
    const r = await admitLearning(f.ctx, "foreground");
    await processLearning(f.ctx, r!.id);
    expect((await readLearning(f.ctx, r!.id)).review.state).toBe("failed");
    expect((await readMemory(f.ctx.storage, f.agent.id)).markdown).toBe("");
  });
});

describe("owner-only learning changes", () => {
  for (const kind of ["anonymous", "session-request", "automation", "other-project"] as const)
    test(`known revisions and a forged CLI source cannot authorize ${kind}`, async () => {
      const f = await fixture();
      await f.enable();
      const review = await admitLearning(f.ctx, "foreground");
      const pending = await processLearning(f.ctx, review!.id);
      const policy = await readPolicy(f.ctx, f.agent.id);
      const subject =
        kind === "session-request"
          ? {
              kind: "session-request" as const,
              sessionId: "source-session",
              requestId: "source-request",
              deviceId: "device",
            }
          : {
              kind: "automation" as const,
              runId: "run",
              commandRef: "pstdio.agents.command.learning.process",
              deviceId: "device",
            };
      const ctx = {
        ...f.ctx,
        invocation: {
          source: "cli" as const,
          authority:
            kind === "anonymous"
              ? undefined
              : {
                  version: 1 as const,
                  projectId: kind === "other-project" ? "different" : "project",
                  deviceId: "device",
                  subject: kind === "other-project" ? { kind: "human" as const, principalId: "forged-owner" } : subject,
                },
        },
      };
      await expect(
        configureLearning(ctx, {
          agentId: f.agent.id,
          expectedRevision: policy.revision,
          enabled: false,
          maxReviewsPerDay: 1,
        }),
      ).rejects.toThrow("Only the project owner");
      for (const decision of ["approve", "reject"] as const)
        await expect(
          decideLearning(ctx, {
            proposalId: pending.id,
            expectedRevision: pending.revision,
            expectedMemoryRevision: pending.memoryRevision,
            decision,
          }),
        ).rejects.toThrow("Only the project owner");
      expect((await readPolicy(f.ctx, f.agent.id)).revision).toBe(policy.revision);
      expect((await readLearning(f.ctx, pending.id)).review.state).toBe("pending");
      expect((await readMemory(f.ctx.storage, f.agent.id)).entries).toHaveLength(0);
    });
});

test("requires an explicit native approval choice and preserves the dialog on errors", async () => {
  const f = await fixture();
  await f.enable();
  const markdown = "---\nsource: project guidance\n---\n\nUse public APIs\n\n<!-- Keep the note visible. -->";
  f.setOutput(
    JSON.stringify({
      reason: "Keep the verified rule",
      operations: [{ kind: "add", entryId: "fact", content: markdown, sourceMessageIds: ["message-1"] }],
    }),
  );
  const r = await admitLearning(f.ctx, "foreground");
  await processLearning(f.ctx, r!.id);
  const p = (await readLearning(f.ctx, r!.id)).review;
  const renderer = {
    rendererId: "proposal",
    resource: {
      type: "agent-learning",
      id: p.id,
      projectId: "project",
      extensionId: "pstdio.agents",
      metadata: { revision: p.revision },
    },
  };
  const body = proposalView.body;
  if (body.kind !== "controls" || !body.onApply) throw new Error("Missing proposal controls");
  const form = await body.query(f.ctx, { renderer });
  expect(form.params?.find((param) => param.id === "after")).toMatchObject({
    defaultValue: markdown,
    type: "text",
    readOnly: true,
    singleLine: false,
  });
  expect(form.params?.find((param) => param.id === "decision")).toMatchObject({
    defaultValue: "",
    options: [
      { id: "approve", name: "Approve proposed memory" },
      { id: "reject", name: "Reject proposed memory" },
    ],
  });
  await expect(body.onApply(f.ctx, { renderer, values: { decision: "" } })).rejects.toThrow("Choose Approve or Reject");
  expect((await readMemory(f.ctx.storage, f.agent.id)).markdown).toBe("");
  f.ctx.commands.execute = async (command, input) => {
    const action = command.id === learningApproveCommand.id ? learningApproveCommand : learningRejectCommand;
    return { ok: true, status: "success", value: await action.run(f.ctx, input.params as never) } as never;
  };
  let navigationRequests = 0;
  f.ctx.navigation.open = () => {
    navigationRequests++;
  };
  await body.onApply(f.ctx, { renderer, values: { decision: "approve" } });
  expect((await readMemory(f.ctx.storage, f.agent.id)).markdown).toBe(markdown);
  expect(navigationRequests).toBe(0);
  const applied = await body.query(f.ctx, { renderer });
  expect(applied.readOnly).toBe(true);
  expect(applied.params?.some((param) => param.id === "decision")).toBe(false);
});

describe("learning publication races", () => {
  test("a committed proposal still has its memory snapshot after a lost response", async () => {
    const f = await fixture();
    await f.enable();
    const review = await admitLearning(f.ctx, "foreground");
    const commit = f.ctx.storage.records.commitIfCurrent;
    f.ctx.storage.records.commitIfCurrent = async (input) => {
      const saved = await commit(input);
      if (saved && input.edits.some((edit) => (edit.replace as { state?: string } | undefined)?.state === "pending"))
        throw new Error("Lost publication response");
      return saved;
    };
    const pending = await processLearning(f.ctx, review!.id);
    expect(pending.state).toBe("pending");
    await decideLearning(f.ctx, {
      proposalId: pending.id,
      expectedRevision: pending.revision,
      expectedMemoryRevision: pending.memoryRevision,
      decision: "approve",
    });
    expect((await readMemory(f.ctx.storage, f.agent.id)).markdown).toBe("Use public APIs");
  });
  test("competing reflections reserve capacity conditionally", async () => {
    const f = await fixture();
    await f.enable(1);
    const reviews = await Promise.all(
      ["one", "two"].map((key) => admitLearning(f.ctx, "foreground", { mode: "reflect", key })),
    );
    expect(reviews.filter((review) => review?.state === "queued")).toHaveLength(1);
    expect(reviews.filter((review) => review?.state === "skipped")).toHaveLength(1);
    expect((await readPolicy(f.ctx, f.agent.id)).used).toBe(1);
  });
  test("simultaneous reflections with the same key recover one admission", async () => {
    const f = await fixture();
    await f.enable();
    const both = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    let lookups = 0;
    f.setBeforeCapability(async () => {
      if (++lookups === 2) both.resolve();
      await release.promise;
    });
    const requests = Promise.all(
      [1, 2].map(() => admitLearning(f.ctx, "foreground", { mode: "reflect", key: "same" })),
    );
    await both.promise;
    release.resolve();
    const [first, second] = await requests;
    expect(first?.state).toBe("queued");
    expect(second?.id).toBe(first?.id);
    expect((await readPolicy(f.ctx, f.agent.id)).used).toBe(1);
  });
  test("keeps pending snapshots out of reads, restore targets and approved history", async () => {
    const f = await fixture();
    await f.enable();
    const r = await admitLearning(f.ctx, "foreground");
    await processLearning(f.ctx, r!.id);
    const pending = (await readLearning(f.ctx, r!.id)).review;
    await expect(readMemory(f.ctx.storage, f.agent.id, pending.candidateRevision)).rejects.toThrow("not been approved");
    const history = await f.ctx.storage.records.query({
      index: memoryIndex.name,
      where: {
        all: [
          { field: "agentId", op: "eq", value: f.agent.id },
          { field: "visible", op: "eq", value: true },
        ],
      },
      fields: [],
    });
    expect(history.records).toHaveLength(1);
  });
  test("returns no-change reflection without creating a memory proposal", async () => {
    const f = await fixture();
    await f.enable();
    f.setOutput(JSON.stringify({ reason: "No durable changes", operations: [] }));
    const r = await admitLearning(f.ctx, "foreground");
    await processLearning(f.ctx, r!.id);
    expect((await readLearning(f.ctx, r!.id)).review.state).toBe("skipped");
    expect((await readMemory(f.ctx.storage, f.agent.id)).markdown).toBe("");
  });
  test("retention cannot delete a snapshot approved after its selection", async () => {
    const f = await fixture();
    await f.enable();
    const r = await admitLearning(f.ctx, "foreground");
    await processLearning(f.ctx, r!.id);
    const proposal = (await readLearning(f.ctx, r!.id)).review;
    const snapshot = await f.ctx.storage.records.read(f.ctx.storage.records.id(memoryKey(proposal.candidateRevision!)));
    await f.ctx.storage.records.commit({
      operationId: crypto.randomUUID(),
      edits: [
        {
          recordId: snapshot.recordId,
          expectedRevision: snapshot.revision,
          set: { "/createdAt": "2020-01-01T00:00:00.000Z" },
        },
      ],
    });
    const query = f.ctx.storage.records.query;
    f.ctx.storage.records.query = async (input) => {
      const page = await query(input);
      if (input.index === memoryIndex.name && page.records.length) {
        await decideLearning(f.ctx, {
          proposalId: proposal.id,
          expectedRevision: proposal.revision,
          expectedMemoryRevision: proposal.memoryRevision,
          decision: "approve",
        });
      }
      return page;
    };
    await collectLearning(f.ctx);
    expect((await readMemory(f.ctx.storage, f.agent.id)).markdown).toBe("Use public APIs");
    expect((await readLearning(f.ctx, proposal.id)).review.state).toBe("applied");
  });
  test("an expired proposal cannot publish memory before the collector runs", async () => {
    const f = await fixture();
    await f.enable();
    const r = await admitLearning(f.ctx, "foreground");
    await processLearning(f.ctx, r!.id);
    const saved = await readLearning(f.ctx, r!.id);
    await f.ctx.storage.records.commit({
      operationId: crypto.randomUUID(),
      edits: [
        {
          recordId: saved.record.recordId,
          expectedRevision: saved.record.revision,
          set: { "/createdAt": new Date(Date.now() - 31 * 86400000).toISOString() },
        },
      ],
    });
    const query = f.ctx.storage.records.query;
    let selected = false;
    f.ctx.storage.records.query = async (input) => {
      const page = await query(input);
      if (input.index === learningIndex.name && page.records.length && !selected) {
        selected = true;
        await expect(
          decideLearning(f.ctx, {
            proposalId: saved.review.id,
            expectedRevision: saved.review.revision,
            expectedMemoryRevision: saved.review.memoryRevision,
            decision: "approve",
          }),
        ).rejects.toThrow("expired");
      }
      return page;
    };
    await collectLearning(f.ctx);
    expect((await readLearning(f.ctx, saved.review.id)).review.state).toBe("expired");
    expect((await readMemory(f.ctx.storage, f.agent.id)).markdown).toBe("");
  });
  test("a late worker cannot overwrite the proposal published by another worker", async () => {
    const f = await fixture();
    await f.enable();
    const r = await admitLearning(f.ctx, "foreground");
    const api = f.ctx.sessions.restricted!;
    api.output = async () => null;
    await processLearning(f.ctx, r!.id);
    const firstReady = Promise.withResolvers<void>();
    const releaseSecond = Promise.withResolvers<void>();
    let calls = 0;
    api.output = async ({ key }) => {
      calls++;
      if (calls === 1) await firstReady.promise;
      else {
        firstReady.resolve();
        await releaseSecond.promise;
      }
      return {
        receipt: (await api.get({ key }))!,
        text: JSON.stringify({
          reason: "Verified rule",
          operations: [{ kind: "add", entryId: "fact", content: "Use public APIs", sourceMessageIds: ["message-1"] }],
        }),
      };
    };
    const first = processLearning(f.ctx, r!.id);
    const second = processLearning(f.ctx, r!.id);
    await first;
    expect((await readLearning(f.ctx, r!.id)).review.state).toBe("pending");
    releaseSecond.resolve();
    await second;
    expect((await readLearning(f.ctx, r!.id)).review.state).toBe("pending");
  });
  test("one failed cancellation cannot prevent other reviews from being cancelled", async () => {
    const f = await fixture();
    await f.enable();
    const first = await admitLearning(f.ctx, "foreground", { mode: "reflect", key: "one" });
    const second = await admitLearning(f.ctx, "foreground", { mode: "reflect", key: "two" });
    const attempts: string[] = [];
    f.ctx.sessions.restricted!.cancel = async ({ key }) => {
      attempts.push(key);
      if (key === `learning:${first!.id}`) throw new Error("inert cancellation failure");
    };
    const policy = await readPolicy(f.ctx, f.agent.id);
    await configureLearning(f.ctx, {
      agentId: f.agent.id,
      expectedRevision: policy.revision,
      enabled: false,
      maxReviewsPerDay: 10,
    });
    expect(attempts).toContain(`learning:${second!.id}`);
    expect((await readLearning(f.ctx, first!.id)).review).toMatchObject({
      state: "cancelling",
      cancellationPending: true,
    });
    expect((await readLearning(f.ctx, second!.id)).review.state).toBe("cancelled");
    await learningDispatch.run(f.ctx, {});
    expect(attempts.filter((key) => key === `learning:${first!.id}`)).toHaveLength(2);
  });
});

test("Agent Off suppresses new learning and fences a fresh review admission race", async () => {
  const f = await fixture();
  await f.enable();
  await f.setEnabled(false);
  expect(await admitLearning(f.ctx, "foreground")).toBeNull();
  expect((await readPolicy(f.ctx, f.agent.id)).used).toBe(0);
  await f.setEnabled(true);
  const review = await admitLearning(f.ctx, "foreground");
  f.setBeforeSubmit(() => f.setEnabled(false).then(() => undefined));
  await processLearning(f.ctx, review!.id);
  expect(f.submissions).toHaveLength(0);
  expect(f.cancelled).toHaveLength(0);
  f.setBeforeSubmit();
  await f.setEnabled(true);
  await processLearning(f.ctx, review!.id);
  expect(f.submissions).toHaveLength(1);
  expect((await readLearning(f.ctx, review!.id)).review.state).toBe("pending");
});
test("Agent Off preserves receipt-only recovery of an already accepted learning review", async () => {
  const f = await fixture();
  await f.enable();
  const review = await admitLearning(f.ctx, "foreground");
  f.setReviewStatus("running");
  await processLearning(f.ctx, review!.id);
  expect(f.submissions).toHaveLength(1);
  await f.setEnabled(false);
  f.setReviewStatus("completed");
  await processLearning(f.ctx, review!.id);
  expect(f.submissions).toHaveLength(1);
  expect(f.cancelled).toHaveLength(0);
  expect((await readLearning(f.ctx, review!.id)).review.state).toBe("pending");
});

test("automatic hints cannot re-admit sources beyond deduplication retention", async () => {
  const f = await fixture();
  await f.enable();
  f.setSourceCreatedAt(new Date(Date.now() - 91 * 86400000).toISOString());
  expect(await admitLearning(f.ctx, "foreground")).toBeNull();
  expect((await readPolicy(f.ctx, f.agent.id)).used).toBe(0);
  expect((await admitLearning(f.ctx, "foreground", { mode: "reflect", key: "owner-request" }))?.state).toBe("queued");
});

test("Off during capability lookup cannot reserve budget or queue a new review", async () => {
  const f = await fixture();
  await f.enable();
  f.setBeforeCapability(() => f.setEnabled(false).then(() => undefined));
  const review = await admitLearning(f.ctx, "foreground");
  expect(review?.state).toBe("skipped");
  expect((await readPolicy(f.ctx, f.agent.id)).used).toBe(0);
  expect(f.submissions).toHaveLength(0);
});
test("failed newest cancellations cannot starve older cleanup receipts", async () => {
  const f = await fixture();
  await f.enable();
  const base = await admitLearning(f.ctx, "foreground");
  const attempts = new Set<string>();
  f.ctx.sessions.restricted!.cancel = async ({ key }) => {
    attempts.add(key);
    throw new Error("inert failure");
  };
  for (let index = 0; index < 51; index++) {
    const id = `cancellation-${index}`;
    await f.ctx.storage.records.commit({
      operationId: crypto.randomUUID(),
      edits: [
        {
          recordId: f.ctx.storage.records.id(`learning:${id}`),
          replace: {
            ...base!,
            id,
            state: "cancelling",
            cancellationPending: true,
            createdAt: new Date(Date.now() - index * 1000).toISOString(),
          },
        },
      ],
    });
  }
  await learningDispatch.run(f.ctx, {});
  await learningDispatch.run(f.ctx, {});
  expect(attempts.size).toBe(51);
  expect(attempts.has("learning:cancellation-50")).toBe(true);
});
test("durable source catch-up reviews tasks from the enabled policy after early completion", async () => {
  const { routineFixture } = await import("./routine.test-fixture");
  const { wakeAgent, refreshRun } = await import("./runs");
  const f = await routineFixture();
  f.ctx.invocation = {
    authority: {
      version: 1,
      projectId: f.ctx.projectId,
      deviceId: "device",
      subject: { kind: "human", principalId: "fixture-owner" },
    },
  };
  await f.ctx.storage.records.defineIndexes([agentIndex, memoryIndex, runIndex, learningIndex]);
  const target = {
    contractVersion: 1 as const,
    id: "qualified-v1:catch-up",
    label: "Inert catch-up review",
    harness: { harnessId: "review-only", model: "exact-review-model" },
  };
  f.ctx.sessions.restricted = {
    qualifiedTarget: async () => target,
    qualifiedTargets: async () => ({ items: [target], nextCursor: null }),
    capability: async () => ({ contractVersion: 1, supported: true }),
    source: async () => {
      throw new Error("No native inference in this fixture");
    },
    submit: async () => {
      throw new Error("No native inference in this fixture");
    },
    get: async () => null,
    output: async () => null,
    cancel: async () => {},
  };
  f.ctx.automation.enqueue = async () => ({}) as never;
  f.ctx.commands.execute = (async (_command, input) => ({
    ok: true,
    status: "success",
    value: await refreshRun(f.ctx, String((input?.params as { runId: string }).runId)),
  })) as typeof f.ctx.commands.execute;
  const submit = f.ctx.sessions.submissions.submit;
  f.ctx.sessions.submissions.submit = async (input) => {
    const receipt = await submit(input);
    receipt.status = "completed";
    receipt.exitCause = "completed";
    await learningCompletionHook.run(
      { ...f.ctx, eventId: "completed", deliveryId: "early" },
      { sessionId: receipt.sessionId, projectId: f.ctx.projectId },
    );
    return receipt;
  };
  const beforeOptIn = await wakeAgent(f.ctx, { agentId: f.agent.id, key: "before-opt-in", prompt: "Earlier task" });
  await configureLearning(f.ctx, {
    agentId: f.agent.id,
    expectedRevision: "off",
    enabled: true,
    maxReviewsPerDay: 10,
    reviewHarnessId: target.harness.harnessId,
    reviewTargetId: target.id,
  });
  const run = await wakeAgent(f.ctx, { agentId: f.agent.id, key: "fast", prompt: "Inert task" });
  const activity = await activityList.run(f.ctx, { agentId: f.agent.id });
  expect(activity.items.find((item) => item.id === beforeOptIn.id)).toMatchObject({ canReflect: true });
  expect((await f.ctx.storage.records.query({ index: learningIndex.name, fields: ["id"] })).records).toHaveLength(0);
  await learningDispatch.run(f.ctx, {});
  const reviews = await f.ctx.storage.records.query({ index: learningIndex.name, fields: ["id"] });
  expect(reviews.records).toHaveLength(1);
  expect((await readLearning(f.ctx, String(reviews.records[0]!.fields.id))).review.sourceRunId).toBe(run.id);
  expect((await readPolicy(f.ctx, f.agent.id)).used).toBe(1);
  const reflection = await admitLearning(f.ctx, beforeOptIn.id, { mode: "reflect", key: "owner-request" });
  expect(reflection).toMatchObject({ sourceRunId: beforeOptIn.id, state: "queued" });
});

for (const change of ["disable", "replace-target"] as const)
  test(`a committed learning ${change} fences new admission before cancellation completes`, async () => {
    const f = await fixture();
    await f.enable();
    const review = await admitLearning(f.ctx, "foreground");
    const before = (await loadAgent(f.ctx.storage, f.agent.id)).agent;
    const reached = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const query = f.ctx.storage.records.query;
    let held = false;
    let changing: Promise<unknown> | undefined;
    f.ctx.storage.records.query = async (input) => {
      if (input.index === learningIndex.name && !held) {
        held = true;
        reached.resolve();
        await release.promise;
      }
      return query(input);
    };
    let changedAtSubmit = false;
    f.setBeforeSubmit(async () => {
      const policy = await readPolicy(f.ctx, f.agent.id);
      const alternate = {
        ...f.reviewTarget(),
        id: "qualified-v1:alternate",
        harness: { harnessId: "alternate-review", model: "exact-alternate-model" },
      };
      if (change === "replace-target")
        f.ctx.sessions.restricted!.qualifiedTarget = async ({ harnessId }) =>
          harnessId === alternate.harness.harnessId ? alternate : f.reviewTarget();
      changing = configureLearning(f.ctx, {
        agentId: f.agent.id,
        expectedRevision: policy.revision,
        enabled: change !== "disable",
        maxReviewsPerDay: 10,
        ...(change === "replace-target"
          ? { reviewHarnessId: alternate.harness.harnessId, reviewTargetId: alternate.id }
          : {}),
      });
      await reached.promise;
      const current = await readPolicy(f.ctx, f.agent.id);
      changedAtSubmit = change === "disable" ? !current.enabled : current.reviewHarness?.id === alternate.id;
    });
    try {
      await processLearning(f.ctx, review!.id);
      expect(changedAtSubmit).toBe(true);
      expect(f.submissions).toHaveLength(0);
      const currentPolicy = await readPolicy(f.ctx, f.agent.id);
      expect((await loadAgent(f.ctx.storage, f.agent.id)).agent).toEqual({
        ...before,
        learningPolicyRevision: currentPolicy.revision,
      });
    } finally {
      release.resolve();
      await changing;
    }
  });

test("native executor chooser continues past an empty bounded provider page", async () => {
  const f = await fixture();
  const cursors: Array<string | undefined> = [];
  f.ctx.sessions.restricted!.qualifiedTargets = async ({ cursor } = {}) => {
    cursors.push(cursor);
    return cursor === "after-fifty-handles"
      ? { items: [f.reviewTarget()], nextCursor: null }
      : { items: [], nextCursor: "after-fifty-handles" };
  };
  const renderer = { resource: { id: f.agent.id, metadata: { revision: "off" } } } as never;
  expect("onValueChange" in policyView.body).toBe(false);
  const first = await policyView.body.query(f.ctx, { renderer });
  expect(first.params?.find(({ id }) => id === "reviewTargetId")).toMatchObject({ options: [] });
  const firstPager = first.params?.find((param) => param.type === "actions");
  expect(firstPager).toMatchObject({
    defaultValue: "",
    options: [{ id: reviewTargetPageActionValue("next"), name: "More review executors" }],
  });
  if (!firstPager) throw new Error("Missing first pager.");
  const navigations: Parameters<typeof f.ctx.navigation.open>[0][] = [];
  f.ctx.navigation.open = (target) => {
    navigations.push(target);
  };
  await policyView.body.onApply!(f.ctx, { renderer, values: { [firstPager.id]: reviewTargetPageActionValue("next") } });
  const navigation = navigations[0];
  if (navigation?.kind !== "dialog" || !navigation.resource) throw new Error("Missing next executor dialog.");
  expect(navigation.resource.metadata?.targetCursor).toBe("after-fifty-handles");
  const nextRenderer = { rendererId: "learning-settings", resource: navigation.resource };
  const next = await policyView.body.query(f.ctx, { renderer: nextRenderer });
  expect(next.params?.find(({ id }) => id === "reviewTargetId")).toMatchObject({
    options: [{ id: reviewTargetSelectionValue(f.reviewTarget()) }],
  });
  const nextPager = next.params?.find((param) => param.type === "actions");
  expect(nextPager).toMatchObject({
    defaultValue: "",
    options: [{ id: reviewTargetPageActionValue("first", "after-fifty-handles"), name: "First review executors" }],
  });
  expect(nextPager?.id).not.toBe(firstPager.id);
  if (!nextPager) throw new Error("Missing next pager.");
  await policyView.body.onApply!(f.ctx, {
    renderer,
    values: { [nextPager.id]: reviewTargetPageActionValue("first", "after-fifty-handles") },
  });
  expect(navigations[1]).toMatchObject({ resource: { metadata: { revision: "off" } } });
  expect((await readPolicy(f.ctx, f.agent.id)).revision).toBe("off");
  const target = f.reviewTarget();
  f.ctx.commands.execute = (async (_ref, { params }) => {
    try {
      return { ok: true, value: await configureLearning(f.ctx, params as Parameters<typeof configureLearning>[1]) };
    } catch (error) {
      return { ok: false, reason: (error as Error).message };
    }
  }) as typeof f.ctx.commands.execute;
  for (const forged of [
    { ...target, harness: { ...target.harness, harnessId: "unselected-harness" } },
    { ...target, id: "qualified-v1:forged" },
  ])
    await expect(
      policyView.body.onApply!(f.ctx, {
        renderer,
        values: { reviewTargetId: reviewTargetSelectionValue(forged), enabled: true, maxReviewsPerDay: 10 },
      }),
    ).rejects.toThrow("changed or is unavailable");
  f.changeReviewTarget();
  await expect(
    policyView.body.onApply!(f.ctx, {
      renderer,
      values: { reviewTargetId: reviewTargetSelectionValue(target), enabled: true, maxReviewsPerDay: 10 },
    }),
  ).rejects.toThrow("changed or is unavailable");
  expect((await readPolicy(f.ctx, f.agent.id)).enabled).toBe(false);
  await policyView.body.onApply!(f.ctx, {
    renderer,
    values: { reviewTargetId: reviewTargetSelectionValue(f.reviewTarget()), enabled: true, maxReviewsPerDay: 10 },
  });
  expect((await readPolicy(f.ctx, f.agent.id)).enabled).toBe(true);
  await policyView.body.onApply!(f.ctx, {
    renderer: {
      rendererId: "learning-settings",
      resource: {
        type: "persistent-agent",
        id: f.agent.id,
        metadata: { revision: (await readPolicy(f.ctx, f.agent.id)).revision },
      },
    },
    values: { reviewTargetId: "", enabled: false, maxReviewsPerDay: 10 },
  });
  expect((await readPolicy(f.ctx, f.agent.id)).enabled).toBe(false);
  expect((await readPolicy(f.ctx, f.agent.id)).reviewHarness).toBeUndefined();
  expect(cursors.every((cursor) => cursor === undefined || cursor === "after-fifty-handles")).toBe(true);
});
