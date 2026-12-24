import type { CredentialListOutput, ExperimentalUsageLimitsOutput, UsageLimitsGo } from "@opencode/client";
import { type CommandContext, defineCommand, l10n } from "@pstdio/sdk/extensions";
import { resolveOpencodeCommand } from "./cli";

type QuotaContext = Pick<CommandContext, "process" | "signal">;
type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

export const normalizeOpencodeQuotas = (native: { data: unknown }) => {
  const data = native.data as ExperimentalUsageLimitsOutput["data"];
  const limits: { id: string; label: string; remainingPercent: number; resetsAt?: string; windowMinutes?: number }[] =
    [];
  const add = (id: string, label: string, used: number, resetsAt: number, windowMinutes?: number) => {
    if (!Number.isFinite(used)) return;
    limits.push({
      id,
      label,
      remainingPercent: Math.max(0, Math.min(100, 100 - used)),
      ...(windowMinutes ? { windowMinutes } : {}),
      ...(Number.isFinite(resetsAt) ? { resetsAt: new Date(resetsAt).toISOString() } : {}),
    });
  };
  if (data?.go) {
    // Go meters a rolling 5-hour window, a weekly window, and a month anchored to the subscription date.
    for (const [id, label, windowMinutes] of [
      ["rolling", "Go 5-hour window", 300],
      ["weekly", "Go weekly", 10080],
      ["monthly", "Go monthly", undefined],
    ] as const) {
      const meter = data.go[id];
      if (meter) add(id, label, meter.percent, meter.resetsAt, windowMinutes);
    }
  }
  for (const budget of data?.budgets ?? []) {
    if (!Number.isFinite(budget.limit) || budget.limit < 0 || !Number.isFinite(budget.spent)) continue;
    add(
      `budget.${budget.id}`,
      "Account budget",
      budget.limit === 0 ? 100 : (budget.spent / budget.limit) * 100,
      budget.resetsAt,
    );
  }
  return {
    status: limits.length ? ("available" as const) : ("unavailable" as const),
    checkedAt: new Date().toISOString(),
    limits,
    ...(!limits.length ? { message: "No account quota is available from OpenCode for the connected providers." } : {}),
  };
};

// A standalone server can take most of the 15s hourly job to start. Share the budget with the Go fallback.
const remainingMs = (deadline: number) => {
  const ms = Math.ceil(deadline - performance.now());
  if (ms <= 0) throw new DOMException("Quota check timed out.", "TimeoutError");
  return ms;
};

const nativeApi = async (ctx: QuotaContext, path: string, deadline: number) => {
  ctx.signal?.throwIfAborted();
  const result = await ctx.process.run({
    command: [resolveOpencodeCommand(), "api", "GET", path, "--standalone"],
    timeoutMs: remainingMs(deadline),
  });
  if (result.exitCode !== 0) throw new Error("OpenCode request failed.");
  return JSON.parse(result.stdout) as unknown;
};

/** OpenCode Go and Zen keys both authenticate against the console that meters Go. */
const GO_INTEGRATIONS = ["opencode-go", "opencode"];
const GO_USAGE_URL = "https://opencode.ai/zen/go/v1/usage";

const goMeter = (value: unknown) => {
  const meter = value as { status?: unknown; percent?: unknown; resetsAt?: unknown } | undefined;
  if (!meter || typeof meter.percent !== "number") return undefined;
  return {
    percent: meter.percent,
    limited: meter.status === "rate-limited",
    resetsAt: typeof meter.resetsAt === "string" ? Date.parse(meter.resetsAt) : Number.NaN,
  };
};

/**
 * OpenCode reports Go usage only for an OpenCode Console sign-in. A Go subscription connected with an
 * API key gets nothing from the native endpoint, so ask the Go usage endpoint with that key directly.
 * The key stays in this function: it is never returned, logged, or included in an error.
 */
const readGoUsageWithKey = async (ctx: QuotaContext, fetcher: Fetcher, deadline: number) => {
  const native = (await nativeApi(ctx, "/api/credential", deadline)) as { data?: CredentialListOutput };
  const credentials = native.data ?? [];
  const candidates = GO_INTEGRATIONS.flatMap((integration) =>
    credentials.filter((entry) => entry.integrationID === integration && entry.active),
  );
  let rejected = false;
  for (const { value } of candidates) {
    if (value.type !== "key" && value.type !== "oauth") continue;
    const secret = value.type === "key" ? value.key : value.access;
    ctx.signal?.throwIfAborted();
    const timeout = AbortSignal.timeout(Math.min(5_000, remainingMs(deadline)));
    const signal = ctx.signal ? AbortSignal.any([ctx.signal, timeout]) : timeout;
    const response = await fetcher(GO_USAGE_URL, { headers: { authorization: `Bearer ${secret}` }, signal });
    if (response.status === 401 || response.status === 403) {
      rejected = true;
      continue;
    }
    if (!response.ok) throw new Error("OpenCode Go usage request failed.");
    const usage = ((await response.json()) as { usage?: Record<string, unknown> }).usage;
    const rolling = goMeter(usage?.rolling);
    const weekly = goMeter(usage?.weekly);
    const monthly = goMeter(usage?.monthly);
    if (rolling && weekly && monthly) return { go: { rolling, weekly, monthly } satisfies UsageLimitsGo };
  }
  return rejected ? { rejected } : {};
};

const quotaFailureMessage = (error: unknown) => {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  if (code === "ENOENT" || code === "EACCES") return "Could not start OpenCode. Check its installation.";
  if (
    (error instanceof DOMException && error.name === "TimeoutError") ||
    (error instanceof Error && error.message.includes("Command timed out after"))
  )
    return "The OpenCode quota check timed out. Try again in a minute.";
  return "Could not read OpenCode quotas. Try again in a minute.";
};

export const readOpencodeQuotas = async (ctx: QuotaContext, fetcher: Fetcher = fetch) => {
  try {
    const deadline = performance.now() + 14_000;
    const native = (await nativeApi(ctx, "/api/experimental/usage/limits", deadline)) as { data: unknown };
    const data = native.data as ExperimentalUsageLimitsOutput["data"];
    if (data?.go) return normalizeOpencodeQuotas(native);
    const fallback = await readGoUsageWithKey(ctx, fetcher, deadline).catch((error) => {
      ctx.signal?.throwIfAborted();
      if (normalizeOpencodeQuotas(native).status === "available") return {};
      throw error;
    });
    const report = normalizeOpencodeQuotas({ data: { ...data, ...("go" in fallback ? { go: fallback.go } : {}) } });
    if (report.status === "unavailable" && "rejected" in fallback) {
      return { ...report, message: "OpenCode Go rejected the saved key. Replace the API key in OpenCode." };
    }
    return report;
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
  description: l10n("quotas.description", "Read OpenCode Go quota windows and account budgets through the native API."),
  cli: true,
  async run(ctx) {
    return {
      ...(await readOpencodeQuotas(ctx)),
      restartAfterQuotaReset: (await ctx.settings.get("restartAfterQuotaReset")) === true,
    };
  },
});
