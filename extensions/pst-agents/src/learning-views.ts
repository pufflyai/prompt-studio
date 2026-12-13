import { readCollectionViewPage } from "@pstdio/sdk/data";
import {
  defineCommand,
  definePage,
  defineResourceKind,
  defineView,
  l10n,
  params,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { z } from "zod";
import { settingsTarget } from "./agent-ui-views";
import { ownedAgent, selectedAgentId } from "./commands";
import { agentsChanged } from "./events";
import { showProposal } from "./learning-candidate";
import { learningApproveCommand, learningRejectCommand } from "./learning-commands";
import { learningProposalDecision, learningProposalTextFields } from "./learning-proposal-fields";
import { learningSettingsTitle, openPolicy, policyPage, policyView } from "./learning-settings";
import { learningIndex, learningKind, readLearning } from "./learning-storage";
import { agentsPageReference } from "./navigation";
import { agentKind, agentRef } from "./profiles";
import { StaleRevision } from "./storage";

const learningTitle = l10n("learning.title", "Learning");
const learningProposalTitle = l10n("learning.proposal", "Review proposed memory");

export const proposalView = defineView({
  id: "learning-proposal",
  title: learningProposalTitle,
  body: {
    kind: "controls",
    async query(ctx, { renderer }) {
      const id = z.string().parse(renderer.resource?.id);
      const { review } = await readLearning(ctx, id);
      const pending = review.state === "pending";
      if (pending && review.revision !== renderer.resource?.metadata?.revision) throw new StaleRevision();
      if (!["pending", "applied", "rejected"].includes(review.state))
        return {
          readOnly: true,
          params: [{ id: "status", name: "Review status", type: "readOnly", value: review.reason ?? review.state }],
        };
      const proposal = await showProposal(ctx, id);
      return {
        readOnly: !pending,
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
          ...learningProposalTextFields({
            source: proposal.messages.map(({ id, text }) => `Message ${id}\n\n${text}`).join("\n\n---\n\n"),
            before: proposal.before,
            after: proposal.after,
          }),
          pending
            ? learningProposalDecision
            : { id: "status", name: "Review status", type: "readOnly", value: review.state },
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
    },
  },
});
const proposalPage = definePage({
  id: "learning-proposal",
  title: learningProposalTitle,
  path: "learning-proposal",
  mode: workbenchModes.project,
  parent: agentsPageReference,
  resource: { kinds: [{ kind: "resource-kind", id: learningKind }] },
  main: { kind: "view", view: proposalView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
const learningTable = defineView({
  id: "learning-reviews",
  title: learningTitle,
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
    toolbarActions: [{ id: "settings", label: learningSettingsTitle, command: openPolicy.ref, icon: "settings" }],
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
  title: learningTitle,
  path: "agent-learning",
  mode: workbenchModes.project,
  parent: agentsPageReference,
  resource: { kinds: [{ kind: "resource-kind", id: agentKind }] },
  main: { kind: "view", view: learningTable.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
export const openLearning = defineCommand({
  id: "learning.open",
  title: learningTitle,
  params: { agentId: params.text({ resolvedFrom: "resource" }) },
  async run(ctx, input) {
    const agent = await ownedAgent(ctx, selectedAgentId(ctx, input.agentId));
    ctx.navigation.open(settingsTarget(agentRef(ctx, agent), "memory"));
  },
});
export const learningResource = defineResourceKind({ id: learningKind, label: "Learning review", icon: "book-open" });
export const learningViews = [policyView, proposalView, learningTable];
export const learningPages = [policyPage, proposalPage, learningPage];
export const learningViewCommands = [openLearning, openPolicy];
