import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { selectedAgentId } from "./commands";
import { admitLearning, decideLearning, processLearning } from "./learning";
import { showProposal } from "./learning-candidate";
import { configureLearning, learningIndex, readLearning, readPolicy } from "./learning-storage";
import { agentCommands } from "./public";
import { readRecordPage } from "./storage";

const agentId = params.text({ required: true, resolvedFrom: "resource", label: "Supervisor" });
const proposalId = params.text({ required: true, resolvedFrom: "resource", label: "Proposal" });
const revision = params.text({ required: true, label: "Observed proposal revision" });
export const configureLearningCommand = defineCommand({
  id: "learning.configure",
  requiresOwnerConfirmation: true,
  title: "Configure learning",
  cli: true,
  params: {
    agentId,
    expectedRevision: params.text({ required: true, label: "Observed learning policy revision" }),
    enabled: params.boolean({ required: true, label: "Review completed tasks" }),
    maxReviewsPerDay: params.number({ required: true, label: "Daily review limit" }),
    reviewHarnessId: params.text({ label: "Selected review harness" }),
    reviewTargetId: params.text({ label: "Selected qualified review target" }),
  },
  run: configureLearning,
});
export const learningTargetsCommand = defineCommand({
  id: "learning.targets",
  title: "List qualified review executors",
  cli: true,
  params: {
    agentId,
    harnessId: params.text({ label: "Harness for exact lookup" }),
    limit: params.number({ label: "Provider page size" }),
    cursor: params.text({ label: "Cursor" }),
  },
  async run(ctx, input) {
    await readPolicy(ctx, input.agentId);
    const api = ctx.sessions.restricted;
    if (input.harnessId) return (await api?.qualifiedTarget?.({ harnessId: input.harnessId })) ?? null;
    return (
      (await api?.qualifiedTargets?.({ limit: input.limit, cursor: input.cursor })) ?? { items: [], nextCursor: null }
    );
  },
});
export const learningPolicyCommand = defineCommand({
  id: "learning.policy",
  title: "Read learning policy",
  cli: true,
  params: { agentId },
  run: (ctx, input) => readPolicy(ctx, input.agentId),
});
export const learningListCommand = defineCommand({
  id: "learning.list",
  title: "List learning reviews",
  cli: true,
  params: { agentId, limit: params.number({ label: "Page size" }), cursor: params.text({ label: "Cursor" }) },
  async run(ctx, input) {
    await readPolicy(ctx, input.agentId);
    return readRecordPage(ctx.storage, learningIndex.name, {
      limit: input.limit,
      cursor: input.cursor,
      where: { field: "agentId", op: "eq", value: input.agentId },
    });
  },
});
export const learningShowCommand = defineCommand({
  id: "learning.show",
  title: "Show learning proposal",
  cli: true,
  params: { proposalId },
  async run(ctx, input) {
    const { review } = await readLearning(ctx, input.proposalId);
    return review.state === "pending" || review.state === "applied" || review.state === "rejected"
      ? showProposal(ctx, input.proposalId)
      : review;
  },
});
const decisionCommand = (decision: "approve" | "reject") =>
  defineCommand({
    id: `learning.${decision}`,
    requiresOwnerConfirmation: true,
    title: decision === "approve" ? "Approve proposed memory" : "Reject proposed memory",
    cli: true,
    params: {
      proposalId,
      expectedRevision: revision,
      expectedMemoryRevision: params.text({ required: true, label: "Observed memory revision" }),
    },
    run: (ctx, input) => decideLearning(ctx, { ...input, decision }),
  });
export const learningApproveCommand = decisionCommand("approve");
export const learningRejectCommand = decisionCommand("reject");
export const learningProcessCommand = defineCommand({
  id: "learning.process",
  title: "Process restricted learning review",
  automation: true,
  params: { proposalId },
  run: (ctx, input) => processLearning(ctx, input.proposalId),
});
export const reflectCommand = defineCommand({
  id: "reflect",
  title: l10n("learning.reflect", "Reflect on a completed task"),
  cli: true,
  params: {
    agentId: params.text({ resolvedFrom: "resource", label: "Supervisor" }),
    runId: params.text({ required: true, label: "Completed run" }),
    key: params.text({ label: "Reflection key" }),
  },
  async run(ctx, input) {
    const id = selectedAgentId(ctx, input.agentId);
    if (!(await readPolicy(ctx, id)).enabled) throw new Error("Enable learning before requesting a reflection.");
    const run = await ctx.commands.execute(agentCommands.runsShow, {
      params: { runId: input.runId },
    });
    if (!run.ok) throw new Error(run.reason);
    if (run.value.agentId !== id) throw new Error("Choose a completed run belonging to this agent.");
    if (!input.key && ctx.invocation.source === "cli") throw new Error("Provide a reflection key with --key.");
    const review = await admitLearning(ctx, input.runId, {
      mode: "reflect",
      key: z.string().parse(input.key ?? ctx.invocationId),
    });
    if (!review) throw new Error("Turn Supervisor On and choose a successfully completed task.");
    if (review.state === "queued")
      await ctx.automation.enqueue({
        command: learningProcessCommand.ref,
        input: { params: { proposalId: review.id } },
        key: `learning:${review.id}`,
      });
    return review;
  },
});
export const learningCommands = [
  configureLearningCommand,
  learningTargetsCommand,
  learningPolicyCommand,
  learningListCommand,
  learningShowCommand,
  learningApproveCommand,
  learningRejectCommand,
  learningProcessCommand,
  reflectCommand,
];
