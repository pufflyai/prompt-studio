import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { addRadar, radarItems, readRadar, reviseRadar } from "./radar-records";
import type { Run } from "./schemas";

export const pausedChannelIds = async (ctx: ExtensionContextBase) =>
  new Set((await radarItems(ctx, "paused-channels")).filter((item) => item.paused !== false).map((item) => item.id));

export async function savePause(ctx: ExtensionContextBase, id: string, paused: boolean) {
  // Older records only carried an ID. A false value leaves this channel reusable.
  const kind = "paused-channels";
  const previous = await readRadar(ctx, kind, id);
  if (previous) await reviseRadar(ctx, kind, previous, { id, paused });
  else if (paused) await addRadar(ctx, kind, { id, paused });
}
// Runs come newest first. The newest finished run that tried the channel decides, so a run that reads it clears the mark.
export const needsLogin = (runs: Run[], channelId: string) => {
  const skip = (run: Run) => run.skippedSites?.find((item) => item.site === channelId);
  const tried = runs.find((run) => run.status === "done" && (run.searches?.[channelId] || skip(run)));
  return tried ? Boolean(skip(tried)?.needsLogin) : false;
};
