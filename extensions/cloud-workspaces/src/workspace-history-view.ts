import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { deployedName, getDeployed, workspaceAccess } from "./deployed-controller";
import type { WorkspaceActivity } from "./workspace-history";
import { defaultHistoryRange, historyRanges, workspaceHistoryCommandId } from "./workspace-history-range";

const read = defineCommand({
  id: workspaceHistoryCommandId,
  title: l10n("cloud-workspaces.read-running-workspace-history", "Read running workspace history"),
  cli: true,
  params: {
    range: params.select({
      label: l10n("cloud-workspaces.time-range", "Time range"),
      options: [...historyRanges],
    }),
  },
  async run(ctx, input) {
    const access = await workspaceAccess(ctx);
    const range = input.range ?? defaultHistoryRange;
    const [settings, activity] = await Promise.all([
      ctx.settings.all(),
      getDeployed<WorkspaceActivity>(access, `/v1/workspaces/activity?range=${encodeURIComponent(range)}`, ctx.signal),
    ]);
    return { name: deployedName(settings, access), ...activity };
  },
});

export const workspaceHistoryCommands = { [workspaceHistoryCommandId]: read };
