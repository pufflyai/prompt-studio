import { defineCommand, l10n } from "@pstdio/sdk/extensions";
import { readPlanMetadata } from "./placement-store";

export const timelineSettingsCommand = defineCommand({
  id: "timeline.settings.read",
  title: l10n("timeline.settings.read.title", "Read milestones"),
  run(ctx) {
    return readPlanMetadata(ctx.storage);
  },
});
