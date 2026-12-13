import {
  defineCommand,
  definePage,
  defineView,
  l10n,
  packageAsset,
  params,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { ownedAgent, selectedAgentId } from "./commands";
import { agentsPageReference } from "./navigation";
import { agentKind, agentRef } from "./profiles";

export const learningSettingsTitle = l10n("learning.settings", "Learning settings");
export const policyView = defineView({
  id: "learning-settings",
  title: learningSettingsTitle,
  body: {
    kind: "webview",
    entry: packageAsset("./ui/review-settings-entry.tsx", import.meta.url),
    capabilities: ["commands.execute", "editing.session"],
  },
});
export const policyPage = definePage({
  id: "learning-settings",
  title: learningSettingsTitle,
  path: "learning-settings",
  mode: workbenchModes.project,
  parent: agentsPageReference,
  resource: { kinds: [{ kind: "resource-kind", id: agentKind }] },
  main: { kind: "view", view: policyView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
export const openPolicy = defineCommand({
  id: "learning.open-settings",
  title: learningSettingsTitle,
  params: { agentId: params.text({ resolvedFrom: "resource" }) },
  async run(ctx, input) {
    const agent = await ownedAgent(ctx, selectedAgentId(ctx, input.agentId));

    ctx.navigation.open({
      kind: "dialog",
      page: policyPage.ref,
      resource: agentRef(ctx, agent),
    });
  },
});
