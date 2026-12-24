import { type CommandContext, commandRef } from "@pstdio/sdk/extensions";
import { type SavedSample, saveQuotaHistory } from "./quota-history";
import { readQuotaOverview } from "./quotas";

// Sessions kept quota samples before Agent Quotas owned them; import what it still has once.
const sessionsHistory = commandRef<Record<string, never>, SavedSample[]>({
  extensionId: "pstdio.session-browser",
  id: "quota-history",
});

export const readOverview = async (ctx: CommandContext, refresh = false) => {
  const reports = await readQuotaOverview(ctx, refresh);
  const migrations = ctx.storage.collection<boolean>("migrations");
  const migrated = await migrations.get("quota-history");
  const result = migrated ? undefined : await ctx.commands.execute(sessionsHistory, { params: {} });
  ctx.signal?.throwIfAborted();
  const legacy = result?.ok ? result.value : [];
  const overview = await saveQuotaHistory(ctx.storage, reports, Date.now(), ctx.signal, legacy);
  // The Sessions export may arrive after Agent Quotas through an independent extension update.
  if (result?.ok) await migrations.put("quota-history", true);
  return overview;
};
