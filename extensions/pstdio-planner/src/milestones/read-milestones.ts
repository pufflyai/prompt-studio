import { defineCommand, l10n } from "@pstdio/sdk/extensions";
import { readMilestones } from "./store";

export const readMilestonesCommand = defineCommand({
  id: "timeline.settings.read",
  title: l10n("timeline.settings.read.title", "Read milestones"),
  run(ctx) {
    return readMilestones(ctx.storage);
  },
});
