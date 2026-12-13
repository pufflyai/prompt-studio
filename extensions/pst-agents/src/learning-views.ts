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
import { learningSettingsTitle, openPolicy, policyPage, policyView } from "./learning-settings";
import { learningIndex, learningKind, readLearning } from "./learning-storage";
import { agentsPageReference } from "./navigation";
import { agentKind, agentRef } from "./profiles";

const learningTitle = l10n("learning.title", "Learning");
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
      const agent = await ownedAgent(ctx, review.agentId);
      ctx.navigation.open(settingsTarget(agentRef(ctx, agent), "memory"));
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
export const learningViews = [policyView, learningTable];
export const learningPages = [policyPage, learningPage];
export const learningViewCommands = [openLearning, openPolicy];
