import { type CommandContext, commandRef } from "@pstdio/sdk/extensions";
import { type SavedSample, saveQuotaHistory } from "./quota-history";
import { readQuotaOverview } from "./quotas";

const sources = ["pstdio.session-browser", "pstdio.home"].map((extensionId) =>
  commandRef<Record<string, never>, SavedSample[]>({ extensionId, id: "quota-history" }),
);

export const readOverview = async (ctx: CommandContext, refresh = false) => {
  const reports = await readQuotaOverview(ctx, refresh);
  const migrations = ctx.storage.collection<boolean>("migrations");
  const migrated = await migrations.get("quota-history");
  const results = migrated
    ? []
    : await Promise.all(sources.map((source) => ctx.commands.execute(source, { params: {} })));
  ctx.signal?.throwIfAborted();
  const legacy = results.flatMap((result) => (result.ok ? result.value : []));
  const overview = await saveQuotaHistory(ctx.storage, reports, Date.now(), ctx.signal, legacy);
  // The Sessions export may arrive after Agent Quotas through an independent extension update.
  if (results[0]?.ok && results.every((result) => result.ok || result.code === "command_not_found"))
    await migrations.put("quota-history", true);
  return overview;
};
