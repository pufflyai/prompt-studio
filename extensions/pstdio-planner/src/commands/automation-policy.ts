import { defineCommand, l10n } from "@pstdio/sdk/extensions";
import { maxInProgressSetting, resolveMaxInProgress } from "../data/automation-policy";

export const automationPolicyCommand = defineCommand({
  id: "automation-policy",
  title: l10n("commands.automationPolicy.title", "Read Planner automation policy"),
  cli: true,
  async run(ctx) {
    return { maxInProgress: resolveMaxInProgress(await ctx.settings.get(maxInProgressSetting)) };
  },
});
