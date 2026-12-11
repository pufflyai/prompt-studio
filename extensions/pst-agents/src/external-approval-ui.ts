import { defineCommand, definePage, defineView, params, workbenchModes } from "@pstdio/sdk/extensions";
import { z } from "zod";
import french from "../l10n/fr.json" with { type: "json" };
import { ownedAgent } from "./commands";
import { approveExternal } from "./external-targets";
import { agentsPageReference } from "./navigation";
import { agentKind, agentRef } from "./profiles";

const inputs = [
  ["appId", "external.app", "Slack app ID"],
  ["teamId", "external.team", "Slack workspace ID"],
  ["channelId", "external.channel", "Slack channel ID"],
] as const;
const approval = z.object({
  appId: z.string(),
  teamId: z.string(),
  channelId: z.string(),
  enabled: z.boolean(),
});

export const externalApprovalView = defineView({
  id: "external-approval",
  title: approveExternal.title,
  body: {
    kind: "controls",
    async query(ctx, { renderer }) {
      await ownedAgent(ctx, z.string().parse(renderer.resource?.id));
      const inFrench = renderer.pageParams?.language === "fr";
      return {
        params: [
          ...inputs.map(([id, key, fallback]) => ({
            id,
            name: inFrench ? french[key] : fallback,
            type: "text" as const,
            singleLine: true,
            defaultValue: "",
          })),
          {
            id: "enabled",
            name: inFrench ? french["external.enabled"] : "Allow this channel",
            type: "boolean" as const,
            defaultValue: false,
          },
        ],
      };
    },
    async onApply(ctx, { renderer, values }) {
      const agentId = z.string().parse(renderer.resource?.id);
      const result = await ctx.commands.execute(approveExternal.ref, {
        params: { agentId, ...approval.parse(values) },
      });
      if (!result.ok) throw new Error(result.reason);
    },
  },
});

export const externalApprovalPage = definePage({
  id: "external-approval",
  title: approveExternal.title,
  path: "slack-approval",
  mode: workbenchModes.project,
  parent: agentsPageReference,
  resource: { kinds: [{ kind: "resource-kind", id: agentKind }] },
  params: { language: { type: "string", values: ["en", "fr"], default: "en" } },
  main: { kind: "view", view: externalApprovalView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});

export const openExternalApproval = defineCommand({
  id: "open-external-approval",
  title: approveExternal.title,
  params: { agentId: params.text({ required: true }), locale: params.text() },
  async run(ctx, { agentId, locale }) {
    const agent = await ownedAgent(ctx, agentId);
    ctx.navigation.open({
      kind: "dialog",
      page: externalApprovalPage.ref,
      resource: agentRef(ctx, agent),
      params: { language: locale?.toLowerCase().split("-")[0] === "fr" ? "fr" : "en" },
    });
  },
});
