import { describe, expect, test } from "bun:test";
import type { RestrictedSessionsApi, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { agentIndex, memoryIndex, runIndex } from "./indexes";
import { admitLearning, decideLearning, processLearning } from "./learning";
import { configureLearning, learningIndex, readLearning, readPolicy } from "./learning-storage";
import { applyMemory, readMemory } from "./memory";
import { createAgent, loadAgent } from "./profiles";

async function fixture() {
  const storage = createMemoryStorage();
  await storage.records.defineIndexes([agentIndex, memoryIndex, runIndex, learningIndex]);
  const submissions: unknown[] = [];
  const cancelled: string[] = [];
  let output = JSON.stringify({
    reason: "Keep the verified rule",
    operations: [{ kind: "add", entryId: "fact", content: "Use public APIs", sourceMessageIds: ["message-1"] }],
  });
  let successful = true;
  let capability = true;
  let triggerKind = "manual";
  let beforeSubmit: (() => Promise<void>) | undefined;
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
    capability: async () => ({ contractVersion: 1, supported: capability }),
    source: async ({ sessionId, requestId }) => ({
      projectId: "project",
      deviceId: "device",
      sessionId,
      requestId,
      messages: [{ id: "message-1", text: "Use public APIs" }],
    }),
    submit: async (input) => {
      submissions.push(input);
      await beforeSubmit?.();
      return { ...receipt, key: input.key };
    },
    get: async ({ key }) => ({ ...receipt, key }),
    output: async ({ key }) => ({ receipt: { ...receipt, key }, text: output }),
    cancel: async ({ key }) => {
      cancelled.push(key);
    },
  };
  const ctx = makeCommandContext({
    projectId: "project",
    storage,
    params: {},
    overrides: {
      extensionId: "pstdio.agents",
      account: { projectSyncStatus: async () => ({ state: "local", offlineReady: true }) },
      workspaces: {
        get: async () => ({ id: "workspace", projectId: "project", rootPath: "/fixture" }),
        getCapacity: async () => ({ deviceId: "device", deviceName: "Fixture", activeCount: 0, limit: null }),
      },
      sessions: { restricted },
      commands: {
        execute: async () =>
          ({
            ok: true,
            status: "success",
            value: {
              id: "foreground",
              projectId: "project",
              agentId: agent.id,
              createdAt: "2026-12-10",
              harness: "fixture",
              workspaceId: "workspace",
              configRevision: agent.configRevision,
              identityRevision: agent.identityRevision,
              memoryRevision: agent.memoryRevision,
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
    harness: { harnessId: "fixture" },
    workspaceId: "workspace",
  });
  return {
    ctx,
    agent,
    submissions,
    cancelled,
    setOutput: (text: string) => {
      output = text;
    },
    setSuccessful: (value: boolean) => {
      successful = value;
    },
    setTrigger: (value: string) => {
      triggerKind = value;
    },
    setCapability: (value: boolean) => {
      capability = value;
    },
    setBeforeSubmit: (fn: () => Promise<void>) => {
      beforeSubmit = fn;
    },
    enable: async (maxReviewsPerDay = 10) =>
      configureLearning(ctx, {
        agentId: agent.id,
        expectedRevision: (await readPolicy(ctx, agent.id)).revision,
        enabled: true,
        maxReviewsPerDay,
      }),
  };
}

describe("approval-only learning", () => {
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
