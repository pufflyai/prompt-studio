import { readCollectionViewPage } from "@pstdio/sdk/data";
import {
  defineCommand,
  definePage,
  defineResourceKind,
  defineView,
  params,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { z } from "zod";
import { ownedAgent, selectedAgentId } from "./commands";
import { agentsChanged } from "./events";
import { showProposal } from "./learning-candidate";
import {
  configureLearningCommand,
  learningApproveCommand,
  learningRejectCommand,
  reflectCommand,
} from "./learning-commands";
import { learningIndex, learningKind, readLearning, readPolicy } from "./learning-storage";
import { qualifiedReviewApi, reviewTargetChoices } from "./learning-targets";
import { agentsPageReference } from "./navigation";
import { agentKind, agentRef } from "./profiles";
import { StaleRevision } from "./storage";

const policyView = defineView({
  id: "learning-settings",
  title: "Learning settings",
  body: {
    kind: "controls",
    async query(ctx, { renderer }) {
      const agent = await ownedAgent(ctx, z.string().parse(renderer.resource?.id));
      const policy = await readPolicy(ctx, agent.id);
      if (policy.revision !== renderer.resource?.metadata?.revision) throw new StaleRevision();
      const available = !!(await qualifiedReviewApi(ctx, policy.reviewHarness));
      const targets = await reviewTargetChoices(ctx, policy.reviewHarness);
      return {
        params: [
          {
            id: "capability",
            type: "readOnly",
            name: "Review execution",
            value: available
              ? "Qualified restricted review available"
              : "Choose an available qualified review executor before enabling learning.",
          },
          {
            id: "reviewTargetId",
            type: "selection",
            name: "Review executor",
            description:
              "Send completed task excerpts and current project memory only to this selected destination and model. The ordinary task harness is unchanged.",
            options: targets.items.map((target) => ({
              id: target.id,
              name: `${target.label} · ${target.harness.model}`,
            })),
            defaultValue: policy.reviewHarness?.id ?? "",
            clearable: true,
          },
          {
            id: "enabled",
            type: "boolean",
            name: "Review completed tasks",
            description:
              "Off by default. Reviews use an additional model session. Every memory change needs your approval.",
            defaultValue: policy.enabled,
          },
          {
            id: "maxReviewsPerDay",
            type: "number",
            name: "Daily review limit",
            description:
              "1–10 reviews per agent per UTC day. Each review is limited to 10 minutes and 16 KiB of output; model usage may incur costs.",
            defaultValue: policy.maxReviewsPerDay,
          },
        ],
      };
    },
    async onApply(ctx, { renderer, values }) {
      const agentId = z.string().parse(renderer.resource?.id);
      const policy = await readPolicy(ctx, agentId);
      const targets = await reviewTargetChoices(ctx, policy.reviewHarness);
      const selectedId = z.string().parse(values.reviewTargetId ?? "");
      const selected = targets.items.find(({ id }) => id === selectedId);
      const outcome = await ctx.commands.execute(configureLearningCommand.ref, {
        params: {
          agentId,
          expectedRevision: z.string().parse(renderer.resource?.metadata?.revision),
          enabled: z.boolean().parse(values.enabled),
          maxReviewsPerDay: z.number().parse(values.maxReviewsPerDay),
          reviewHarnessId: selected?.harness.harnessId,
          reviewTargetId: selectedId,
        },
      });
      if (!outcome.ok) throw new Error(outcome.reason);
      const agent = await ownedAgent(ctx, outcome.value.agentId);
      ctx.navigation.open({ kind: "page", page: learningPage.ref, resource: agentRef(ctx, agent) });
    },
  },
});
const policyPage = definePage({
  id: "learning-settings",
  title: "Learning settings",
  path: "learning-settings",
  mode: workbenchModes.project,
  parent: agentsPageReference,
  resource: { kinds: [{ kind: "resource-kind", id: agentKind }] },
  main: { kind: "view", view: policyView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
const openPolicy = defineCommand({
  id: "learning.open-settings",
  title: "Learning settings",
  params: { agentId: params.text({ resolvedFrom: "resource" }) },
  async run(ctx, input) {
    const agent = await ownedAgent(ctx, selectedAgentId(ctx, input.agentId));
    const policy = await readPolicy(ctx, agent.id);
    ctx.navigation.open({
      kind: "dialog",
      page: policyPage.ref,
      resource: { ...agentRef(ctx, agent), metadata: { revision: policy.revision } },
    });
  },
});

export const proposalView = defineView({
  id: "learning-proposal",
  title: "Review proposed memory",
  body: {
    kind: "controls",
    async query(ctx, { renderer }) {
      const id = z.string().parse(renderer.resource?.id);
      const { review } = await readLearning(ctx, id);
      if (review.revision !== renderer.resource?.metadata?.revision) throw new StaleRevision();
      if (!["pending", "applied", "rejected"].includes(review.state))
        return {
          readOnly: true,
          params: [{ id: "status", name: "Review status", type: "readOnly", value: review.reason ?? review.state }],
        };
      const proposal = await showProposal(ctx, id);
      return {
        readOnly: review.state !== "pending",
        params: [
          {
            id: "reviewExecutor",
            type: "readOnly",
            name: "Review executor",
            value: review.reviewHarness
              ? `${review.reviewHarness.label} · ${review.reviewHarness.harness.model}`
              : "Previously accepted review",
          },
          { id: "reason", type: "readOnly", name: "Reason", value: proposal.candidate.reason },
          {
            id: "source",
            type: "markdown",
            name: "Source request excerpts",
            readOnly: true,
            defaultValue: proposal.messages.map(({ id, text }) => `Message ${id}\n\n${text}`).join("\n\n---\n\n"),
          },
          {
            id: "before",
            type: "markdown",
            name: "Current approved memory at review",
            readOnly: true,
            defaultValue: proposal.before || "(Empty)",
          },
          {
            id: "after",
            type: "markdown",
            name: "Proposed memory",
            readOnly: true,
            defaultValue: proposal.after || "(Empty)",
          },
          {
            id: "decision",
            type: "selection",
            name: "Decision",
            description: "Approval applies this exact proposal only if the memory and learning policy still match.",
            options: [
              { id: "approve", name: "Approve proposed memory" },
              { id: "reject", name: "Reject proposed memory" },
            ],
            defaultValue: "",
            clearable: true,
          },
        ],
      };
    },
    async onApply(ctx, { renderer, values }) {
      const decision = z.enum(["approve", "reject"]).safeParse(values.decision);
      if (!decision.success) throw new Error("Choose Approve or Reject before applying.");
      const saved = await readLearning(ctx, z.string().parse(renderer.resource?.id));
      const command = decision.data === "approve" ? learningApproveCommand : learningRejectCommand;
      const outcome = await ctx.commands.execute(command.ref, {
        params: {
          proposalId: saved.review.id,
          expectedRevision: z.string().parse(renderer.resource?.metadata?.revision),
          expectedMemoryRevision: saved.review.memoryRevision,
        },
      });
      if (!outcome.ok) throw new Error(outcome.reason);
      const agent = await ownedAgent(ctx, saved.review.agentId);
      ctx.navigation.open({ kind: "page", page: learningPage.ref, resource: agentRef(ctx, agent) });
    },
  },
});
const proposalPage = definePage({
  id: "learning-proposal",
  title: "Review proposed memory",
  path: "learning-proposal",
  mode: workbenchModes.project,
  parent: agentsPageReference,
  resource: { kinds: [{ kind: "resource-kind", id: learningKind }] },
  main: { kind: "view", view: proposalView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
const learningTable = defineView({
  id: "learning-reviews",
  title: "Learning",
  body: {
    kind: "dataTable",
    queryMode: "paged",
    initialPageSize: 50,
    pageSizeOptions: [25, 50, 100, 200],
    refreshEvents: [agentsChanged],
    emptyTitle: "No learning reviews",
    emptyDescription:
      "Learning starts off. Enable it in Learning settings to review completed tasks. Every proposed memory change needs approval.",
    columns: [
      { id: "createdAt", type: "date", label: "Created" },
      { id: "state", label: "Status" },
      { id: "mode", label: "Review" },
    ],
    toolbarActions: [
      { id: "settings", label: "Learning settings", command: openPolicy.ref, icon: "settings" },
      {
        id: "reflect",
        label: reflectCommand.title,
        command: reflectCommand.ref,
        input: { runId: params.text({ required: true, label: "Completed run" }) },
        submitLabel: "Request reflection",
      },
    ],
    async query(ctx, { renderer, page, filter, sorts }) {
      const agent = await ownedAgent(ctx, z.string().parse(renderer.resource?.id));
      const result = await readCollectionViewPage(ctx.storage, {
        index: learningIndex.name,
        fields: {
          createdAt: { field: "createdAt", kind: "date", sortable: true },
          state: { field: "state", kind: "string" },
          mode: { field: "mode", kind: "string" },
        },
        where: { field: "agentId", op: "eq", value: agent.id },
        select: ["id", "createdAt", "state", "mode"],
        orderBy: learningIndex.orderBy,
        page,
        filter,
        sorts,
      });
      return {
        page: result.page,
        rows: result.records.map(({ fields }) => ({ id: String(fields.id), values: fields })),
      };
    },
    async onRowActivate(ctx, { row }) {
      const { review } = await readLearning(ctx, row.id);
      ctx.navigation.open({
        kind: "dialog",
        page: proposalPage.ref,
        resource: {
          type: learningKind,
          id: review.id,
          projectId: ctx.projectId,
          extensionId: ctx.extensionId,
          metadata: { revision: review.revision },
        },
      });
    },
  },
});
export const learningPage = definePage({
  id: "agent-learning",
  title: "Learning",
  path: "agent-learning",
  mode: workbenchModes.project,
  parent: agentsPageReference,
  resource: { kinds: [{ kind: "resource-kind", id: agentKind }] },
  main: { kind: "view", view: learningTable.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
export const openLearning = defineCommand({
  id: "learning.open",
  title: "Learning",
  params: { agentId: params.text({ resolvedFrom: "resource" }) },
  async run(ctx, input) {
    const agent = await ownedAgent(ctx, selectedAgentId(ctx, input.agentId));
    ctx.navigation.open({ kind: "page", page: learningPage.ref, resource: agentRef(ctx, agent) });
  },
});
export const learningResource = defineResourceKind({ id: learningKind, label: "Learning review", icon: "book-open" });
export const learningViews = [policyView, proposalView, learningTable];
export const learningPages = [policyPage, proposalPage, learningPage];
export const learningViewCommands = [openLearning, openPolicy];
