import { defineCommand, definePage, defineView, packageAsset, params, workbenchModes } from "@pstdio/sdk/extensions";
import { ownedAgent } from "./commands";
import { approveExternal } from "./external-targets";
import { agentsPageReference } from "./navigation";
import { agentKind, agentRef } from "./profiles";

export const externalApprovalView = defineView({
  id: "external-approval",
  title: approveExternal.title,
  body: {
    kind: "webview",
    entry: packageAsset("./ui/channel-approval-entry.tsx", import.meta.url),
    capabilities: ["commands.execute"],
  },
});

export const externalApprovalPage = definePage({
  id: "external-approval",
  title: approveExternal.title,
  path: "channel-approval",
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
