import { defineCommand, definePage, defineView, params, workbenchModes } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { ownedAgent, selectedAgentId } from "./commands";
import { configureLearningCommand } from "./learning-commands";
import { readPolicy } from "./learning-storage";
import { qualifiedReviewApi, reviewTargetChoices, reviewTargetPageControlId } from "./learning-targets";
import { agentsPageReference } from "./navigation";
import { agentKind, agentRef } from "./profiles";
import { StaleRevision } from "./storage";

export const policyView = defineView({
  id: "learning-settings",
  title: "Learning settings",
  body: {
    kind: "controls",
    async query(ctx, { renderer }) {
      const agent = await ownedAgent(ctx, z.string().parse(renderer.resource?.id));
      const policy = await readPolicy(ctx, agent.id);
      if (policy.revision !== renderer.resource?.metadata?.revision) throw new StaleRevision();
      const available = !!(await qualifiedReviewApi(ctx, policy.reviewHarness));
      const cursor = z.string().optional().parse(renderer.resource?.metadata?.targetCursor);
      const targets = await reviewTargetChoices(ctx, policy.reviewHarness, cursor);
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
          ...(targets.nextCursor || cursor
            ? [
                {
                  id: await reviewTargetPageControlId(cursor),
                  defaultValue: "",
                  type: "actions" as const,
                  name: "Browse review executors",
                  description:
                    "Choose a page action and Apply to browse without saving settings. Then select an executor and Apply your settings.",
                  options: [
                    ...(targets.nextCursor ? [{ id: "next", name: "More review executors" }] : []),
                    ...(cursor ? [{ id: "first", name: "First review executors" }] : []),
                  ],
                },
              ]
            : []),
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
    async onApply(ctx, { renderer, values }): Promise<void> {
      const cursor = z.string().optional().parse(renderer.resource?.metadata?.targetCursor);
      const value = values[await reviewTargetPageControlId(cursor)];
      if (value === "next" || value === "first") {
        const agent = await ownedAgent(ctx, z.string().parse(renderer.resource?.id));
        const policy = await readPolicy(ctx, agent.id);
        if (policy.revision !== renderer.resource?.metadata?.revision) throw new StaleRevision();
        const targets = await reviewTargetChoices(ctx, policy.reviewHarness, cursor);
        if (value === "next" && !targets.nextCursor)
          throw new Error("Review executors changed. Reopen Learning settings.");
        return ctx.navigation.open({
          kind: "dialog",
          page: policyPage.ref,
          resource: {
            ...agentRef(ctx, agent),
            metadata: { revision: policy.revision, ...(value === "next" ? { targetCursor: targets.nextCursor } : {}) },
          },
        });
      }
      const agentId = z.string().parse(renderer.resource?.id);
      const policy = await readPolicy(ctx, agentId);
      const targets = await reviewTargetChoices(ctx, policy.reviewHarness, cursor);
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
      ctx.navigation.open({
        kind: "page",
        page: { kind: "page", id: "agent-learning" },
        resource: agentRef(ctx, agent),
      });
    },
  },
});
export const policyPage = definePage({
  id: "learning-settings",
  title: "Learning settings",
  path: "learning-settings",
  mode: workbenchModes.project,
  parent: agentsPageReference,
  resource: { kinds: [{ kind: "resource-kind", id: agentKind }] },
  main: { kind: "view", view: policyView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
export const openPolicy = defineCommand({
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
