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
    return (await ctx.storage.records.list()).flatMap(({ value }) =>
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      value.kind === "quota-sample" &&
      typeof value.at === "string" &&
      Date.parse(value.at) >= cutoff
        ? [value]
        : [],
    );
  },
});
