import { type CommandContext, commandRef } from "@pstdio/sdk/extensions";
import { type SavedSample, saveQuotaHistory } from "./quota-history";
import { readQuotaOverview } from "./quotas";

const sources = ["pstdio.session-browser", "pstdio.home"].map((extensionId) =>
  commandRef<Record<string, never>, SavedSample[]>({ extensionId, id: "quota-history" }),
);

export const readOverview = async (ctx: CommandContext, refresh = false) => {
  const reports = await readQuotaOverview(ctx, refresh);
  const migrations = ctx.storage.collection<boolean>("migrations");
  // An older shared marker could have been written while Home was disabled. Reimport
  // by source; quota samples are deduplicated by window and hour.
  const results = await Promise.all(
    sources.map(async (source) => {
      const key = `quota-history:${source.extensionId}`;
      if (await migrations.get(key)) return;
      const result = await ctx.commands.execute(source, { params: {} });
      if (result.ok) return { key, samples: result.value };
    }),
  );
  ctx.signal?.throwIfAborted();
  const legacy = results.flatMap((result) => result?.samples ?? []);
  const overview = await saveQuotaHistory(ctx.storage, reports, Date.now(), ctx.signal, legacy);
  for (const result of results) if (result) await migrations.put(result.key, true);
  return overview;
};
