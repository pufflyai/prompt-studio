import { defineCommand, type ExtensionContextBase, l10n, params } from "@pstdio/sdk/extensions";
import { changed } from "./events";
import { requireLocalProject } from "./profiles";
import { cleanupHistory, deleteAgent } from "./retention";

const agentId = params.text({ required: true, label: l10n("agents.agent", "Agent") });

const collectAssetPage = async (ctx: ExtensionContextBase, cursor?: string) => {
  const page = await ctx.storage.assets.collect?.({ cursor, limit: 50 });
  return page
    ? { assetsCollected: !page.blocked && page.nextCursor === null, assetCollection: page }
    : { assetsCollected: false };
};

export const retentionCommands = [
  defineCommand({
    id: "history.cleanup",
    title: l10n("agents.historyCleanup", "Clean retained history"),
    cli: true,
    params: { agentId },
    async run(ctx, input) {
      const result = await cleanupHistory(ctx, input.agentId);
      await changed(ctx, input.agentId);
      return { ...result, ...(await collectAssetPage(ctx)) };
    },
  }),
  defineCommand({
    id: "history.collect-assets",
    title: l10n("agents.collectHistoryAssets", "Collect unreachable agent assets"),
    cli: true,
    params: { cursor: params.text({ label: l10n("agents.assetCollectionCursor", "Asset collection cursor") }) },
    async run(ctx, input) {
      await requireLocalProject(ctx);
      return collectAssetPage(ctx, input.cursor);
    },
  }),
  defineCommand({
    id: "delete",
    title: l10n("agents.delete", "Delete agent"),
    cli: true,
    params: {
      agentId,
      deleteSessions: params.boolean({
        label: l10n("agents.deleteSessions", "Also permanently delete linked host sessions"),
      }),
      expectedRevision: params.text({ required: true, label: l10n("agents.expectedRevision", "Current revision") }),
    },
    async run(ctx, input) {
      const result = await deleteAgent(ctx, input.agentId, input.expectedRevision, input.deleteSessions);
      await changed(ctx, input.agentId);
      return { ...result, ...(await collectAssetPage(ctx)) };
    },
  }),
] as const;
