import { describe, expect, test } from "bun:test";
import type { SessionHistoryApi, SessionSubmissionInput, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { setAgentEnabled } from "./agent-state";
import { activityList } from "./agent-ui";
import { memoryApply } from "./commands";
import { agentIndex, memoryIndex, runIndex } from "./indexes";
import { admitLearning, decideLearning, processLearning } from "./learning";
import { learningCompletionHook, learningDispatch } from "./learning-automation";
import {
  configureLearningCommand,
  learningApproveCommand,
  learningRejectCommand,
  learningShowCommand,
} from "./learning-commands";
import { collectLearning } from "./learning-retention";
import { cancelLearning, configureLearning, learningIndex, readLearning, readPolicy } from "./learning-storage";

import { applyMemory, readMemory } from "./memory";
import { type Agent, createAgent, loadAgent } from "./profiles";
import { agentKey, memoryKey, runKey } from "./storage";

async function seedForeground(
  storage: ReturnType<typeof createMemoryStorage>,
  agent: Agent,
  sourceReceipt: SessionSubmissionReceipt,
  createdAt: string,
) {
  await storage.records.commit({
    operationId: "seed-foreground",
    edits: [
      {
        recordId: storage.records.id(runKey("foreground")),
        replace: {
          id: "foreground",
          projectId: "project",
          agentId: agent.id,
          createdAt: createdAt,
          promptHash: "fixture",
          harness: agent.harness.harnessId,
          workspaceId: agent.workspaceId,
          configRevision: agent.configRevision,
          identityRevision: agent.identityRevision,
          memoryRevision: agent.memoryRevision,
          triggerKind: "manual",
          status: "submitted",
          sessionId: sourceReceipt.sessionId,
          requestId: sourceReceipt.requestId,
          requestStatus: "completed",
          exitCause: "completed",
          admissionKey: sourceReceipt.key,
          deviceId: sourceReceipt.deviceId,
        },
      },
    ],
  });
}

async function fixture() {
  const storage = createMemoryStorage();
  await storage.records.defineIndexes([agentIndex, memoryIndex, runIndex, learningIndex]);
  const submissions: SessionSubmissionInput[] = [];
  const admittedKeys = new Set<string>();
  const cancelled: string[] = [];
  let output = JSON.stringify({
    reason: "Keep the verified rule",
    operations: [{ kind: "add", entryId: "fact", content: "Use public APIs", sourceMessageIds: ["message-1"] }],
  });
  let successful = true;
  let triggerKind = "manual";
  let sourceCreatedAt = new Date().toISOString();
  let sourceLearningPolicyRevision: string | undefined;
  let beforeSubmit: (() => Promise<void>) | undefined;
  const receipt: SessionSubmissionReceipt = {
    key: "review",
    projectId: "project",
    deviceId: "device",
    sessionId: "",
    requestId: "review-request",
    status: "completed",
    assistantMessageIds: ["review-message"],
    exitCause: "completed",
  };
  const reviewSession = (key: string) => `review-session:${key}`;
  const sourceReceipt: SessionSubmissionReceipt = {
    key: "agent-run:foreground",
    projectId: "project",
    deviceId: "device",
    sessionId: "source-session",
    requestId: "source-request",
    status: "completed",
    exitCause: "completed",
    assistantMessageIds: ["source-answer"],
  };
  const submissionsApi = {
    submit: async (input: SessionSubmissionInput) => {
      await beforeSubmit?.();
      for (const guard of [input.precondition!, ...(input.preconditions ?? [])]) {
        const current = await storage.records.read(guard.recordId);
        if (current.revision !== guard.revision) throw new Error("saved state changed");
      }
      submissions.push(input);
      admittedKeys.add(input.key);
      return { ...receipt, key: input.key, sessionId: reviewSession(input.key) };
    },
    get: async ({ key }: { key: string }) => {
      if (key === sourceReceipt.key) return sourceReceipt;
      return admittedKeys.has(key) ? { ...receipt, key, sessionId: reviewSession(key) } : null;
    },
  };
  const history: SessionHistoryApi = {
    search: async () => ({ items: [], nextCursor: null, coverage: "complete", unavailable: [], scannedBytes: 0 }),
    read: async ({ sessionId }) => ({
      items:
        sessionId === "source-session"
          ? [
              {
                sessionId,
                requestId: "source-request",
                messageId: "message-1",
                role: "user",
                excerpt: "Use public APIs",
                truncated: false,
              },
              {
                sessionId,
                messageId: "source-answer",
                role: "assistant",
                excerpt: "The implementation reused a shared helper.",
                truncated: false,
              },
            ]
          : [
              {
                sessionId,
                requestId: receipt.requestId,
                messageId: "review-message",
                role: "assistant",
                excerpt: output,
                truncated: false,
              },
            ],
      nextCursor: null,
      coverage: "complete",
      unavailable: [],
      scannedBytes: 0,
    }),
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
        getDevice: async () => ({ deviceId: "device", deviceName: "Fixture" }),
      },
      sessions: {
        submissions: submissionsApi,
        history,
        stop: async (sessionId) => {
          cancelled.push(sessionId);
        },
      },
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
    harness: { harnessId: "pstdio.harness-open-code.harness.opencode", model: "fixture/normal" },
    workspaceId: "workspace",
  });
  await seedForeground(storage, agent, sourceReceipt, sourceCreatedAt);
  return {
    ctx,
    agent,
    submissions,
    cancelled,
    changeConfig: async () => {
      const current = await storage.records.read(storage.records.id(agentKey(agent.id)));
      await storage.records.commit({
        operationId: crypto.randomUUID(),
        edits: [{ recordId: current.recordId, set: { "/configRevision": crypto.randomUUID() } }],
      });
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
    setReviewStatus: (status: SessionSubmissionReceipt["status"]) => {
      receipt.status = status;
    },
    setEnabled: async (enabled: boolean) =>
      setAgentEnabled(ctx, agent.id, enabled, (await loadAgent(storage, agent.id)).record.revision),
    setBeforeSubmit: (fn?: () => Promise<void>) => {
      beforeSubmit = fn;
    },
    setSourceLearningPolicyRevision: (revision: string) => {
      sourceLearningPolicyRevision = revision;
    },
    enable: async (maxReviewsPerDay = 10) => {
      const current = await readPolicy(ctx, agent.id);
      const policy = await configureLearning(ctx, {
        agentId: agent.id,
        expectedRevision: current.revision,
        expectedConfigRevision: current.configRevision,
        enabled: true,
        maxReviewsPerDay,
      });
      sourceLearningPolicyRevision = policy.revision;
      return policy;
    },
  };
}

describe("ordinary session review", () => {
  test("sync and account outages block private reviews without hiding Supervisor activity", async () => {
    const f = await fixture();
    await f.enable();
    const queued = await admitLearning(f.ctx, "foreground");
    expect(queued?.state).toBe("queued");
    f.ctx.account.projectSyncStatus = async () => ({ state: "synced", offlineReady: true });
    expect(await readPolicy(f.ctx, f.agent.id)).toMatchObject({ enabled: false, available: false });
    expect(await admitLearning(f.ctx, "foreground", { mode: "reflect", key: "shared" })).toBeNull();
    await expect(f.enable()).rejects.toThrow("local single-owner");
    await expect(processLearning(f.ctx, queued!.id)).rejects.toThrow("local single-owner");
    f.ctx.account.projectSyncStatus = async () => {
      throw new Error("account unavailable");
    };
    expect(await admitLearning(f.ctx, "foreground")).toBeNull();
    expect((await readPolicy(f.ctx, f.agent.id)).enabled).toBe(false);
    expect(await activityList.run(f.ctx, { agentId: f.agent.id })).toBeDefined();
    expect(f.submissions).toHaveLength(0);
  });

  test("uses Supervisor's configured model in a new session and submits only the completed request", async () => {
    const f = await fixture();
    const policy = await f.enable();
    expect(policy.enabled).toBe(true);
    const read = f.ctx.sessions.history.read;
    f.ctx.sessions.history.read = async (input) => {
      const page = await read(input);
      if (input.sessionId !== "source-session") return page;
      return {
        ...page,
        items: [
          ...page.items,
          {
            ...page.items[0]!,
            messageId: "other-message",
            requestId: "other-request",
            excerpt: "Unrelated task text",
          },
          {
            ...page.items[1]!,
            messageId: "other-answer",
            excerpt: "Unrelated answer text",
          },
        ],
      };
    };
    const review = await admitLearning(f.ctx, "foreground");
    expect((await processLearning(f.ctx, review!.id)).state).toBe("pending");
    expect(f.submissions).toEqual([
      expect.objectContaining({
        target: expect.objectContaining({ kind: "new", workspaceId: "workspace", harness: f.agent.harness }),
        prompt: expect.stringContaining("Use public APIs"),
      }),
    ]);
    expect(f.submissions[0]!.prompt).toContain("The implementation reused a shared helper.");
    expect(f.submissions[0]!.prompt).not.toContain("Unrelated task text");
    expect(f.submissions[0]!.prompt).not.toContain("Unrelated answer text");
  });

  test("accepts a fenced JSON answer from the review session and rejects truncated history", async () => {
    const f = await fixture();
    await f.enable();
    const fenced = [
      "```json",
      JSON.stringify({
        reason: "Reviewed",
        operations: [{ kind: "add", entryId: "fact", content: "Use public APIs", sourceMessageIds: ["message-1"] }],
      }),
      "```",
    ].join("\n");
    f.setOutput(fenced);
    const review = await admitLearning(f.ctx, "foreground");
    expect((await processLearning(f.ctx, review!.id)).state).toBe("pending");
    const truncated = await admitLearning(f.ctx, "foreground", { mode: "reflect", key: "truncated" });
    const read = f.ctx.sessions.history.read;
    f.ctx.sessions.history.read = async (input) => {
      const page = await read(input);
      if (input.sessionId === "source-session") return page;
      return { ...page, items: page.items.map((item) => ({ ...item, truncated: true })) };
    };
    expect((await processLearning(f.ctx, truncated!.id)).state).toBe("failed");
    expect((await readMemory(f.ctx.storage, f.agent.id)).markdown).toBe("");
  });
});

describe("ordinary review consent and recovery", () => {
  test("legacy opt-in requires the owner to enable ordinary reviews", async () => {
    const f = await fixture();
    await f.ctx.storage.records.commit({
      operationId: "legacy-policy",
      edits: [
        {
          recordId: f.ctx.storage.records.id(`learning-policy:${f.agent.id}`),
          replace: {
            agentId: f.agent.id,
            revision: "legacy",
            enabled: true,
            maxReviewsPerDay: 10,
            day: "",
            used: 0,
            reviewHarness: { id: "historical-executor" },
          },
        },
      ],
    });
    f.setSourceLearningPolicyRevision("legacy");
    expect((await readPolicy(f.ctx, f.agent.id)).enabled).toBe(false);
    expect(await admitLearning(f.ctx, "foreground")).toBeNull();
    expect(f.submissions).toHaveLength(0);
    expect((await f.enable()).enabled).toBe(true);
  });

  test("a changed Supervisor configuration cancels queued reviews and requires fresh consent", async () => {
    const f = await fixture();
    await f.enable();
    const review = await admitLearning(f.ctx, "foreground");
    await f.changeConfig();
    expect((await readPolicy(f.ctx, f.agent.id)).enabled).toBe(false);
    expect((await processLearning(f.ctx, review!.id)).state).toBe("cancelled");
    expect(await admitLearning(f.ctx, "foreground")).toBeNull();
    expect(f.submissions).toHaveLength(0);
  });

  test("stale Learning settings cannot enable reviews with changed Supervisor settings", async () => {
    const f = await fixture();
    const policy = await f.enable();
    await f.changeConfig();
    await expect(
      configureLearning(f.ctx, {
        agentId: f.agent.id,
        expectedRevision: policy.revision,
        expectedConfigRevision: policy.configRevision,
        enabled: true,
        maxReviewsPerDay: 3,
      }),
    ).rejects.toThrow();
    expect((await readPolicy(f.ctx, f.agent.id)).enabled).toBe(false);
  });

  test("saving new consent does not opt previous tasks in to automatic review", async () => {
    const f = await fixture();
    const previous = await f.enable();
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
    f.ctx.sessions.history.read = async () => {
      reads++;
      throw new Error("This review has no source consent.");
    };
    expect((await processLearning(f.ctx, review!.id)).state).toBe("cancelled");
    expect(reads).toBe(0);
    expect(f.submissions).toHaveLength(0);
  });
  test("disabling learning while loading source discards the excerpts before session admission", async () => {
    const f = await fixture();
    const policy = await f.enable();
    const review = await admitLearning(f.ctx, "foreground");
    const reached = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const read = f.ctx.sessions.history.read;
    f.ctx.sessions.history.read = async (input) => {
      reached.resolve();
      await resume.promise;
      return read(input);
    };
    const processing = processLearning(f.ctx, review!.id);
    await reached.promise;
    try {
      await configureLearning(f.ctx, {
        agentId: f.agent.id,
        expectedRevision: policy.revision,
        expectedConfigRevision: policy.configRevision,
        enabled: false,
        maxReviewsPerDay: 10,
      });
    } finally {
      resume.resolve();
    }
    expect((await processing).state).toBe("cancelled");
    expect(f.submissions).toHaveLength(0);
  });
  test("accepted review recovery and approval survive Off", async () => {
    const f = await fixture();
    await f.enable();
    const review = await admitLearning(f.ctx, "foreground");
    const submit = f.ctx.sessions.submissions.submit;
    f.ctx.sessions.submissions.submit = async (input) => {
      await submit(input);
      throw new Error("Lost admission response");
    };
    expect((await processLearning(f.ctx, review!.id)).state).toBe("running");
    await f.setEnabled(false);
    const pending = await processLearning(f.ctx, review!.id);
    expect(pending.state).toBe("pending");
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
  test("disabling learning discards the review result without stopping the ordinary session", async () => {
    const f = await fixture();
    const policy = await f.enable();
    const review = await admitLearning(f.ctx, "foreground");
    f.setReviewStatus("running");
    await processLearning(f.ctx, review!.id);
    await configureLearning(f.ctx, {
      agentId: f.agent.id,
      expectedRevision: policy.revision,
      expectedConfigRevision: policy.configRevision,
      enabled: false,
      maxReviewsPerDay: 10,
    });
    f.setReviewStatus("completed");
    expect((await processLearning(f.ctx, review!.id)).state).toBe("cancelled");
    expect(f.cancelled).toHaveLength(0);
    expect((await readMemory(f.ctx.storage, f.agent.id)).markdown).toBe("");
  });
});

test("uses the final answer to find a recent request after earlier tool output", async () => {
  const f = await fixture();
  await f.enable();
  const get = f.ctx.sessions.submissions.get;
  f.ctx.sessions.submissions.get = async (input) => {
    const receipt = await get(input);
    return receipt && receipt.key === "agent-run:foreground"
      ? { ...receipt, assistantMessageIds: ["oversized-tool-result", "source-answer"] }
      : receipt;
  };
  const read = f.ctx.sessions.history.read;
  f.ctx.sessions.history.read = async (input) => {
    const page = await read(input);
    if (input.sessionId !== "source-session") return page;
    if (input.messageId === "source-answer") return { ...page, items: [page.items[1]!] };
    return {
      ...page,
      items: [{ ...page.items[0]!, requestId: "earlier-request", excerpt: "Earlier task" }],
      nextCursor: "earlier-page",
    };
  };
  f.setOutput(
    JSON.stringify({
      reason: "Learn from the completed answer",
      operations: [
        { kind: "add", entryId: "fact", content: "Reuse the shared helper", sourceMessageIds: ["source-answer"] },
      ],
    }),
  );
  const review = await admitLearning(f.ctx, "foreground");
  expect((await processLearning(f.ctx, review!.id)).state).toBe("pending");
  expect(f.submissions[0]!.prompt).toContain("The implementation reused a shared helper.");
  expect(f.submissions[0]!.prompt).not.toContain("Earlier task");
});

test("proposal publication compares the Supervisor configuration after staging its snapshot", async () => {
  const f = await fixture();
  await f.enable();
  const review = await admitLearning(f.ctx, "foreground");
  const commit = f.ctx.storage.records.commitIfCurrent;
  f.ctx.storage.records.commitIfCurrent = async (input) => {
    if (
      input.edits.some(
        ({ replace }) =>
          typeof replace === "object" && replace !== null && "state" in replace && replace.state === "pending",
      )
    )
      await f.changeConfig();
    return commit(input);
  };
  expect((await processLearning(f.ctx, review!.id)).state).toBe("running");
  expect((await processLearning(f.ctx, review!.id)).state).toBe("cancelled");
  expect((await readMemory(f.ctx.storage, f.agent.id)).markdown).toBe("");
});

test("a lost review receipt cannot cause resubmission when the source receipt also becomes unavailable", async () => {
  const f = await fixture();
  await f.enable();
  const review = await admitLearning(f.ctx, "foreground");
  const submit = f.ctx.sessions.submissions.submit;
  const get = f.ctx.sessions.submissions.get;
  f.ctx.sessions.submissions.submit = async (input) => {
    await submit(input);
    f.ctx.sessions.submissions.get = async () => null;
    throw new Error("Lost response after account changed");
  };
  expect((await processLearning(f.ctx, review!.id)).state).toBe("running");
  await processLearning(f.ctx, review!.id);
  expect(f.submissions).toHaveLength(1);
  f.ctx.sessions.submissions.get = get;
  expect((await processLearning(f.ctx, review!.id)).state).toBe("pending");
});

for (const stage of ["source-session", "review-session"] as const) {
  test(`crossing the review deadline while reading ${stage} cannot start work or publish a late proposal`, async () => {
    const f = await fixture();
    await f.enable();
    const review = await admitLearning(f.ctx, "foreground");
    const now = Date.now;
    const read = f.ctx.sessions.history.read;
    f.ctx.sessions.history.read = async (input) => {
      const page = await read(input);
      if (input.sessionId.startsWith(stage)) Date.now = () => Date.parse(review!.createdAt) + 600_001;
      return page;
    };
    try {
      expect((await processLearning(f.ctx, review!.id)).state).toBe("cancelled");
      expect(f.submissions).toHaveLength(stage === "source-session" ? 0 : 1);
      expect(f.cancelled).toHaveLength(0);
    } finally {
      Date.now = now;
    }
  });
}

test("an existing proposal stays approvable when legacy consent no longer enables new ordinary reviews", async () => {
  const f = await fixture();
  const policy = await f.enable();
  const review = await admitLearning(f.ctx, "foreground");
  const pending = await processLearning(f.ctx, review!.id);
  await f.ctx.storage.records.commit({
    operationId: "legacy-review-policy",
    edits: [
      {
        recordId: f.ctx.storage.records.id(`learning-policy:${f.agent.id}`),
        replace: {
          agentId: f.agent.id,
          revision: policy.revision,
          enabled: true,
          day: "",
          used: 0,
          maxReviewsPerDay: 10,
        },
      },
    ],
  });
  expect((await readPolicy(f.ctx, f.agent.id)).enabled).toBe(false);
  await decideLearning(f.ctx, {
    proposalId: pending.id,
    expectedRevision: pending.revision,
    expectedMemoryRevision: pending.memoryRevision,
    decision: "approve",
  });
  expect((await readMemory(f.ctx.storage, f.agent.id)).markdown).toBe("Use public APIs");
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
  test("starts off and queues nothing before the owner enables learning", async () => {
    const f = await fixture();
    expect((await readPolicy(f.ctx, f.agent.id)).enabled).toBe(false);
    expect(await admitLearning(f.ctx, "foreground")).toBeNull();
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
        expectedConfigRevision: p.configRevision,
        enabled: false,
        maxReviewsPerDay: 10,
      });
    });
    await processLearning(f.ctx, r!.id);
    expect((await readLearning(f.ctx, r!.id)).review.state).toBe("cancelled");
    expect(f.submissions).toHaveLength(0);
    expect(f.cancelled).toHaveLength(0);
    expect((await readMemory(f.ctx.storage, f.agent.id)).markdown).toBe("");
  });
  test("cancelling the review at its own record fences an in-flight submission under the same policy", async () => {
    const f = await fixture();
    const policy = await f.enable();
    const review = await admitLearning(f.ctx, "foreground");
    f.setBeforeSubmit(async () => {
      await cancelLearning(f.ctx, review!.id);
    });
    expect((await processLearning(f.ctx, review!.id)).state).toBe("cancelled");
    expect((await readPolicy(f.ctx, f.agent.id)).revision).toBe(policy.revision);
    expect(f.submissions).toHaveLength(0);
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
          expectedConfigRevision: policy.configRevision,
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

test("owner commands keep proposal markdown intact and require explicit confirmation", async () => {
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
  for (const command of [learningApproveCommand, learningRejectCommand, configureLearningCommand])
    expect(command.requiresOwnerConfirmation).toBe(true);
  expect(await learningShowCommand.run(f.ctx, { proposalId: p.id })).toMatchObject({
    after: markdown,
    state: "pending",
  });
  const params = { proposalId: p.id, expectedRevision: p.revision, expectedMemoryRevision: p.memoryRevision };
  await expect(learningApproveCommand.run(f.ctx, { ...params, expectedRevision: "stale" })).rejects.toThrow();
  expect((await readMemory(f.ctx.storage, f.agent.id)).markdown).toBe("");
  await learningApproveCommand.run(f.ctx, params);
  expect((await readMemory(f.ctx.storage, f.agent.id)).markdown).toBe(markdown);
  expect((await readLearning(f.ctx, p.id)).review.state).toBe("applied");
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
    const read = f.ctx.storage.records.read;
    f.ctx.storage.records.read = async (id) => {
      const result = await read(id);
      if (!result.exists) {
        if (++lookups === 2) both.resolve();
        await release.promise;
      }
      return result;
    };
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
    f.setReviewStatus("running");
    await processLearning(f.ctx, r!.id);
    f.setReviewStatus("completed");
    const firstReady = Promise.withResolvers<void>();
    const releaseSecond = Promise.withResolvers<void>();
    let calls = 0;
    const read = f.ctx.sessions.history.read;
    f.ctx.sessions.history.read = async (input) => {
      if (++calls === 1) await firstReady.promise;
      else {
        firstReady.resolve();
        await releaseSecond.promise;
      }
      return read(input);
    };
    const first = processLearning(f.ctx, r!.id);
    const second = processLearning(f.ctx, r!.id);
    await first;
    expect((await readLearning(f.ctx, r!.id)).review.state).toBe("pending");
    releaseSecond.resolve();
    await second;
    expect((await readLearning(f.ctx, r!.id)).review.state).toBe("pending");
  });
  test("one failed cancellation write cannot prevent other reviews from being cancelled", async () => {
    const f = await fixture();
    const policy = await f.enable();
    const first = await admitLearning(f.ctx, "foreground", { mode: "reflect", key: "one" });
    const second = await admitLearning(f.ctx, "foreground", { mode: "reflect", key: "two" });
    const firstRecord = f.ctx.storage.records.id(`learning:${first!.id}`);
    const commit = f.ctx.storage.records.commitIfCurrent;
    f.ctx.storage.records.commitIfCurrent = async (input) => {
      if (input.edits.some(({ recordId }) => recordId === firstRecord)) throw new Error("inert storage failure");
      return commit(input);
    };
    await configureLearning(f.ctx, {
      agentId: f.agent.id,
      expectedRevision: policy.revision,
      expectedConfigRevision: policy.configRevision,
      enabled: false,
      maxReviewsPerDay: 10,
    });
    expect((await readLearning(f.ctx, first!.id)).review.state).toBe("queued");
    expect((await readLearning(f.ctx, second!.id)).review.state).toBe("cancelled");
    f.ctx.storage.records.commitIfCurrent = commit;
    expect((await processLearning(f.ctx, first!.id)).state).toBe("cancelled");
    expect(f.submissions).toHaveLength(0);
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

test("failed newest cancellations cannot starve older cleanup receipts", async () => {
  const f = await fixture();
  await f.enable();
  const base = await admitLearning(f.ctx, "foreground");
  const attempts = new Set<string>();
  const possibleRecords = new Map(
    Array.from({ length: 51 }, (_, index) => {
      const key = `learning:cancellation-${index}`;
      return [f.ctx.storage.records.id(key), key] as const;
    }),
  );
  const commit = f.ctx.storage.records.commitIfCurrent;
  f.ctx.storage.records.commitIfCurrent = async (input) => {
    const key = input.edits.map(({ recordId }) => possibleRecords.get(recordId)).find(Boolean);
    if (!key) return commit(input);
    attempts.add(key);
    throw new Error("inert storage failure");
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
    expectedConfigRevision: f.agent.configRevision,
    enabled: true,
    maxReviewsPerDay: 10,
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

for (const change of ["disable", "resave"] as const)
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
      changing = configureLearning(f.ctx, {
        agentId: f.agent.id,
        expectedRevision: policy.revision,
        expectedConfigRevision: policy.configRevision,
        enabled: change !== "disable",
        maxReviewsPerDay: 10,
      });
      await reached.promise;
      const current = await readPolicy(f.ctx, f.agent.id);
      changedAtSubmit = current.revision !== policy.revision && current.enabled === (change !== "disable");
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

test.each([true, false])("learning checks for omissions after a saved proposal (tail omitted %s)", async (omitted) => {
  const f = await fixture();
  await f.enable();
  const get = f.ctx.sessions.submissions.get;
  f.ctx.sessions.submissions.get = async (input) => {
    const saved = await get(input);
    if (!saved || saved.sessionId === "source-session") return saved;
    return { ...saved, assistantMessageIds: ["thinking", "review-message", "tail"] };
  };
  const read = f.ctx.sessions.history.read;
  f.ctx.sessions.history.read = async (input) => {
    const page = await read(input);
    if (input.sessionId === "source-session") return page;
    if (input.cursor === "after-proposal") return { ...page, items: [], coverage: omitted ? "partial" : "complete" };
    if (input.messageId === "tail")
      return input.cursor
        ? { ...page, items: [] }
        : { ...page, items: [], coverage: "partial", nextCursor: "continue" };
    return { ...page, coverage: "partial", nextCursor: "after-proposal" };
  };
  const review = await admitLearning(f.ctx, "foreground");
  expect((await processLearning(f.ctx, review!.id)).state).toBe(omitted ? "running" : "pending");
});
