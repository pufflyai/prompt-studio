import { commandRef, defineCommand, l10n } from "@pstdio/sdk/extensions";

const replacement = commandRef<Record<string, never>, unknown[]>({
  extensionId: "pstdio.agent-quotas",
  id: "quotas",
});

/** @deprecated Use pstdio.agent-quotas quotas. */
export const quotas = defineCommand({
  id: "quotas",
  title: l10n("quotas.read", "Read agent quotas"),
  description: "Deprecated. Use agent-quotas quotas.",
  cli: true,
  async run(ctx) {
    const result = await ctx.commands.execute(replacement, { params: {} });
    if (!result.ok) throw new Error(result.reason);
    return result.value;
  },
});

export const quotaHistory = defineCommand({
  id: "quota-history",
  title: l10n("quotas.history", "Read saved Sessions quota history"),
  async run(ctx) {
    const cutoff = Date.now() - 8 * 24 * 60 * 60 * 1000;
    let after: string | undefined;
    const samples = [];
    do {
      const page = await ctx.storage.records.query({ kind: "quota", limit: 100, after });
      for (const { value } of page.rows) {
        if (value.kind === "quota-sample" && typeof value.at === "string" && Date.parse(value.at) >= cutoff)
          samples.push(value);
      }
      after = page.next ?? undefined;
    } while (after);
    return samples;
  },
});
