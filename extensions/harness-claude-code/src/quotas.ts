import { type CommandContext, defineCommand, l10n } from "@pstdio/sdk/extensions";
import { ClaudeQuotaLaunchError, readClaudeUsage } from "./quota-probe";

const labels: Record<string, string> = {
  five_hour: "5-hour window",
  seven_day: "Weekly",
  seven_day_sonnet: "Sonnet weekly",
  seven_day_opus: "Opus weekly",
};
const windowMinutes = (id: string) => {
  if (id.startsWith("seven_day") || id === "model_scoped") return 10080;
  if (id === "five_hour") return 300;
  return undefined;
};

const quotaModelFamily = (id: string, displayName?: string) => {
  if (id === "model_scoped") return /\b(sonnet|opus|haiku|fable)\b/i.exec(displayName ?? "")?.[1]?.toLowerCase();
  return /^seven_day_(sonnet|opus|haiku|fable)$/.exec(id)?.[1];
};

export const normalizeClaudeQuotas = (native: Record<string, unknown>) => {
  const windows = native.rate_limits;
  const limits = Object.entries(windows && typeof windows === "object" ? windows : {}).flatMap(([id, value]) =>
    (Array.isArray(value) ? value : [value]).flatMap((entry) => {
      if (!entry || typeof entry !== "object") return [];
      const window = entry as { utilization?: number; resets_at?: string; display_name?: string };
      if (typeof window.utilization !== "number" || !Number.isFinite(window.utilization)) return [];
      const date = typeof window.resets_at === "string" ? Date.parse(window.resets_at) : NaN;
      let key = id;
      let label = labels[id] ?? id.replaceAll("_", " ");
      if (window.display_name) {
        key = `${id}.${window.display_name}`;
        label = `${window.display_name} weekly`;
      }
      return [
        {
          id: key,
          label,
          remainingPercent: Math.max(0, Math.min(100, 100 - window.utilization)),
          windowMinutes: windowMinutes(id),
          modelFamily: quotaModelFamily(id, window.display_name),
          ...(Number.isFinite(date) ? { resetsAt: new Date(date).toISOString() } : {}),
        },
      ];
    }),
  );
  return {
    status: limits.length ? ("available" as const) : ("unavailable" as const),
    checkedAt: new Date().toISOString(),
    limits,
    ...(!limits.length ? { message: "Claude Code has no account quota data available for this sign-in." } : {}),
  };
};

const quotaFailureMessage = (error: unknown) => {
  if (error instanceof ClaudeQuotaLaunchError) return "Could not start Claude Code. Check its installation.";
  if (error instanceof DOMException && error.name === "TimeoutError")
    return "The Claude Code quota check timed out. Try again in a minute.";
  return "Could not read Claude Code quotas. Try again in a minute.";
};

export const readClaudeQuotas = async (ctx: Pick<CommandContext, "signal">, command?: string[]) => {
  try {
    return normalizeClaudeQuotas(await readClaudeUsage(ctx.signal, command));
  } catch (error) {
    ctx.signal?.throwIfAborted();
    return {
      status: "unavailable" as const,
      checkedAt: new Date().toISOString(),
      limits: [],
      message: quotaFailureMessage(error),
    };
  }
};

export const quotasCommand = defineCommand({
  id: "quotas",
  title: l10n("quotas.title", "Inspect account quotas"),
  description: l10n("quotas.description", "Read Claude Code's native account quota snapshot without starting a turn."),
  cli: true,
  async run(ctx) {
    return {
      ...(await readClaudeQuotas(ctx)),
      restartAfterQuotaReset: (await ctx.settings.get("restartAfterQuotaReset")) === true,
    };
  },
});
