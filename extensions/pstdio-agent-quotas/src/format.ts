import type { ProviderQuotas, QuotaLimit } from "./shared";

export const formatReadingTime = (at: string) =>
  new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** A window that applies to one model family, such as Claude's `seven_day_opus` or `model_scoped`. */
export const isModelSpecific = (limit: QuotaLimit) =>
  limit.modelFamily !== undefined || /^seven_day_|^model_scoped/.test(limit.id);

/**
 * Picks the measured 5-hour and general weekly windows. Model-specific weekly windows stay in the popover.
 */
export const headlineLimits = (provider: ProviderQuotas) => ({
  session: provider.limits.find((limit) => limit.id === "five_hour" || limit.windowMinutes === 300),
  weekly:
    provider.limits.find((limit) => limit.id === "seven_day") ??
    provider.limits.find((limit) => limit.windowMinutes === 10080 && !isModelSpecific(limit)),
});

export const formatPercent = (limit: QuotaLimit | undefined) =>
  limit ? `${Math.round(limit.remainingPercent)}%` : "–";

/** Ignore the forecast until this share of the window has passed: one early burst would project far past 100%. */
export const FORECAST_MIN_ELAPSED = 0.1;
/** On pace to use this much of the window or more: warning (orange). */
export const FORECAST_WARNING = 100;
/** On pace for this much or more, so it runs out with a fifth of the window still to go: error (red). */
export const FORECAST_ERROR = 125;

export interface QuotaForecast {
  /** Percent of the allowance used by the reset at the current pace. */
  projectedPercent: number;
  /** When it runs out at the current pace, only when that is before the reset. */
  runsOutAt?: number;
}

/**
 * Straight-line projection from the window start to the reading, carried on to the reset.
 * The pace uses `observedAt`, the time the reading was taken: a cached reading must not project
 * lower as the clock moves on. `now` only decides whether the window has already reset.
 */
export const forecastLimit = (limit: QuotaLimit, observedAt: number, now = Date.now()): QuotaForecast | undefined => {
  const reset = limit.resetsAt ? Date.parse(limit.resetsAt) : NaN;
  const duration = (limit.windowMinutes ?? 0) * 60_000;
  if (!Number.isFinite(reset) || !Number.isFinite(observedAt) || duration <= 0 || now >= reset) return undefined;
  const start = reset - duration;
  const elapsed = Math.min(observedAt, reset) - start;
  if (elapsed < duration * FORECAST_MIN_ELAPSED) return undefined;
  const used = 100 - limit.remainingPercent;
  const projectedPercent = (used * duration) / elapsed;
  const runsOutAt = used > 0 ? start + (elapsed * 100) / used : undefined;
  return { projectedPercent, ...(runsOutAt !== undefined && runsOutAt < reset ? { runsOutAt } : {}) };
};

export type Severity = "ok" | "warning" | "error";

/** The worse of what is left now and where the current pace leads. */
export const limitSeverity = (limit: QuotaLimit, observedAt: number, now = Date.now()): Severity => {
  if (limit.remainingPercent <= 5) return "error";
  const projected = forecastLimit(limit, observedAt, now)?.projectedPercent ?? 0;
  if (projected >= FORECAST_ERROR) return "error";
  if (limit.remainingPercent <= 20 || projected >= FORECAST_WARNING) return "warning";
  return "ok";
};

/** Chakra semantic color for a limit. */
export const remainingColor = (limit: QuotaLimit | undefined, observedAt: number, now = Date.now()) => {
  if (!limit) return "fg.subtle";
  const severity = limitSeverity(limit, observedAt, now);
  if (severity === "error") return "fg.error";
  if (severity === "warning") return "fg.warning";
  return "fg.muted";
};

/** "2h 14m", "3d 4h", "now". */
export const formatResetIn = (resetsAt: string | undefined, now = Date.now()) => {
  if (!resetsAt) return undefined;
  const minutes = Math.round((Date.parse(resetsAt) - now) / 60_000);
  if (!Number.isFinite(minutes)) return undefined;
  if (minutes <= 0) return "now";
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
};

export const providerSeverity = (provider: ProviderQuotas, now = Date.now()): Severity => {
  if (provider.status !== "available") return "ok";
  const severities = provider.limits.map((limit) => limitSeverity(limit, Date.parse(provider.checkedAt), now));
  if (severities.includes("error")) return "error";
  if (severities.includes("warning")) return "warning";
  return "ok";
};

/** Keep a marginal overflow distinguishable from exactly reaching the limit. */
export const formatProjection = (percent: number) =>
  percent > 100 && Math.round(percent) === 100 ? ">100" : String(Math.round(percent));

/** Both lengths are percentages of the original allowance, not of the smaller remaining balance. */
export const quotaBar = (limit: QuotaLimit, observedAt: number, now: number) => {
  const projected = forecastLimit(limit, observedAt, now)?.projectedPercent;
  const used = 100 - limit.remainingPercent;
  const expected = projected === undefined ? 0 : Math.max(0, projected - used);
  return {
    projected,
    stripedPercent: Math.min(limit.remainingPercent, expected),
    overflow: projected !== undefined && projected > 100,
  };
};
