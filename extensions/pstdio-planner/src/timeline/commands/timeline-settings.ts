import { defineCommand, l10n } from "@pstdio/sdk/extensions";
import { migratePlannerStorage } from "../../data/migrate-storage";
import { readPlanMetadata } from "./placement-store";
import { readTrack } from "./track-commands";

export const timelineSettingsCommand = defineCommand({
  id: "timeline.settings.read",
  title: l10n("timeline.settings.read.title", "Read tracks and milestones"),
  async run(ctx) {
    await migratePlannerStorage(ctx);
    const [track, { deadlines }] = await Promise.all([
      readTrack(ctx)
        .then((property) => ({ tracks: property?.options ?? [] }))
        .catch((error: unknown) => ({ tracks: [], trackError: String(error) })),
      readPlanMetadata(ctx.storage),
    ]);
    return { ...track, deadlines };
  },
});
