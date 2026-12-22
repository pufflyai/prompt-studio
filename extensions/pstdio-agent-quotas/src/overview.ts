import { type CommandContext, commandRef } from "@pstdio/sdk/extensions";
import { type SavedSample, saveQuotaHistory } from "./quota-history";
import { readCache, writeCache } from "./quota-storage";
import { readQuotaOverview } from "./quotas";

// Sessions kept quota samples before Agent Quotas owned them; import what it still has once.
const sessionsHistory = commandRef<Record<string, never>, SavedSample[]>({
  extensionId: "pstdio.session-browser",
  id: "quota-history",
});

export const readOverview = async (ctx: CommandContext, refresh = false) => {
  const reports = await readQuotaOverview(ctx, refresh);
  const migrated = await readCache(ctx, "migrations", "quota-history");
  const result = migrated ? undefined : await ctx.commands.execute(sessionsHistory, { params: {} });
  ctx.signal?.throwIfAborted();
  const legacy = result?.ok ? result.value : [];
  const overview = await saveQuotaHistory(ctx, reports, Date.now(), ctx.signal, legacy);
  // The Sessions export may arrive after Agent Quotas through an independent extension update.
  if (result?.ok) await writeCache(ctx, "migrations", "quota-history", true);
  return overview;
};
