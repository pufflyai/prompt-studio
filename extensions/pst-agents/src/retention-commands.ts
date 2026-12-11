import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { changed } from "./events";
import { cleanupHistory, deleteAgent } from "./retention";

const agentId = params.text({ required: true, label: l10n("agents.agent", "Agent") });

export const retentionCommands = [
  defineCommand({
    id: "history.cleanup",
    title: l10n("agents.historyCleanup", "Clean retained history"),
    cli: true,
    params: { agentId },
    async run(ctx, input) {
      const result = await cleanupHistory(ctx, input.agentId);
      await changed(ctx, input.agentId);
      return result;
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
      return result;
    },
  }),
];
