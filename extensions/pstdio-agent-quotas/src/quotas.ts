import { type CommandContext, commandRef } from "@pstdio/sdk/extensions";
import { restoreMeterReading } from "./quota-history";
import { type ProviderQuotas, QUOTA_REFRESH_MS, type QuotaLimit, type QuotaStatus, quotasChanged } from "./shared";

type QuotaSnapshot = Omit<ProviderQuotas, "id" | "label" | "short">;
// Keep retry timing private. The views receive exactly the last successful observation.
type QuotaCheck = ProviderQuotas & { lastReading?: ProviderQuotas };

// Every harness extension exposes the same `quotas` command. Order sets the default selection.
export const providers = [
  ["harness-claude-code", "Claude Code", "Claude"],
  ["harness-codex", "Codex", "Codex"],
  ["harness-copilot", "GitHub Copilot", "Copilot"],
  ["harness-open-code", "OpenCode", "OpenCode"],
  ["harness-pi", "Pi", "Pi"],
].map(([name, label, short]) => ({
  id: name!,
  label: label!,
  short: short!,
  extensionId: `pstdio.${name}`,
  command: commandRef.forExtension({ publisher: "pstdio", name: name! })<Record<string, never>, QuotaSnapshot>(
    "quotas",
  ),
}));
export type Provider = (typeof providers)[number];

const SNAPSHOTS = "quotas";
const SETTINGS = "settings";
const SELECTION = "selection";
const ENABLED = "enabled";

const isLimit = (limit: unknown): limit is QuotaLimit => {
  const value = limit as QuotaLimit;
  return (
    !!value &&
    typeof value.id === "string" &&
    typeof value.label === "string" &&
    Number.isFinite(value.remainingPercent) &&
    value.remainingPercent >= 0 &&
    value.remainingPercent <= 100 &&
    (value.windowMinutes === undefined || (Number.isFinite(value.windowMinutes) && value.windowMinutes > 0)) &&
    (value.resetsAt === undefined ||
      (typeof value.resetsAt === "string" && Number.isFinite(Date.parse(value.resetsAt))))
  );
};

export const isSnapshot = (value: unknown): value is QuotaSnapshot => {
  const snapshot = value as QuotaSnapshot;
  return (
    !!snapshot &&
    ["available", "unavailable", "unsupported"].includes(snapshot.status) &&
    typeof snapshot.checkedAt === "string" &&
    Number.isFinite(Date.parse(snapshot.checkedAt)) &&
    (snapshot.message === undefined || typeof snapshot.message === "string") &&
    Array.isArray(snapshot.limits) &&
    (snapshot.status !== "available" || snapshot.limits.length > 0) &&
    snapshot.limits.every(isLimit)
  );
};

/** Reuse readings across views for a minute, or until a quota window resets. */
export const isFresh = (cached: ProviderQuotas | undefined, now: number) => {
  if (!cached) return false;
  const age = now - Date.parse(cached.checkedAt);
  if (cached.status !== "available") return age < QUOTA_REFRESH_MS;
  return (
    age < QUOTA_REFRESH_MS &&
    !cached.limits.some((limit) => limit.resetsAt !== undefined && Date.parse(limit.resetsAt) <= now)
  );
};

/** Whether two readings show the same thing. `checkedAt` is ignored: a repeat of the same answer is not a change. */
export const sameReading = (a: ProviderQuotas | undefined, b: ProviderQuotas) =>
  !!a && Bun.deepEquals({ ...a, checkedAt: "" }, { ...b, checkedAt: "" });

/** The saved choice while it is still on, otherwise the first provider that is on. */
export const chooseProvider = <T extends { id: string }>(enabled: readonly T[], saved: string | undefined) =>
  enabled.find((provider) => provider.id === saved) ?? enabled[0];

type Ctx = Pick<CommandContext, "commands" | "storage" | "events" | "signal" | "extensions" | "projectId" | "sessions">;

interface EnabledRecord {
  ids: string[];
  checkedAt: string;
  icons?: Record<string, string>;
}

/** Listing extensions takes seconds on a busy host, so the views' minute refresh reuses the last list. */
export const ENABLED_STALE_MS = 5 * 60_000;
const LIST_TIMEOUT_MS = 5_000;

/** Ids of harness extensions that are turned on and loaded, or undefined when the host did not answer in time. */
const listEnabled = async (ctx: Ctx): Promise<{ ids: string[]; icons: Record<string, string> } | undefined> => {
  if (!ctx.extensions) return undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const inventory = await Promise.race([
      ctx.extensions.list(),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), LIST_TIMEOUT_MS);
      }),
    ]);
    if (!inventory) return undefined;
    const enabled = inventory.extensions.filter((extension) => extension.enabled && extension.status === "loaded");
    const ids = enabled.map((extension) => extension.extensionId);
    const icons = Object.fromEntries(
      enabled.flatMap(({ extensionId, icon }) => {
        const image = icon ?? inventory.marketplace?.find((entry) => entry.extensionId === extensionId)?.icon;
        return image ? [[extensionId, image]] : [];
      }),
    );
    return { ids, icons };
  } catch {
    ctx.signal?.throwIfAborted();
    return undefined;
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Use the latest successful inventory while a new listing is pending.
 */
export const pickEnabled = (listed: string[] | undefined, saved: EnabledRecord | undefined) => {
  const ids = listed ?? saved?.ids;
  return ids ? providers.filter((provider) => ids.includes(provider.extensionId)) : [];
};

/** Providers whose harness extension is turned on and loaded in this project. */
const enabledProviders = async (ctx: Ctx, refresh: boolean) => {
  const settings = ctx.storage.collection<EnabledRecord>(SETTINGS);
  const saved = await settings.get(ENABLED);
  const stale = !saved || Date.now() - Date.parse(saved.checkedAt) >= ENABLED_STALE_MS;
  const listed = refresh || stale ? await listEnabled(ctx) : undefined;
  if (listed) await settings.put(ENABLED, { ...listed, checkedAt: new Date().toISOString() });
  const icons = (listed ?? saved)?.icons;
  return pickEnabled(listed?.ids, saved).map((provider) => ({ ...provider, icon: icons?.[provider.extensionId] }));
};

const unavailable = (provider: Provider, message: string): ProviderQuotas => ({
  id: provider.id,
  label: provider.label,
  short: provider.short,
  status: "unavailable",
  checkedAt: new Date().toISOString(),
  limits: [],
  message,
});

const fetchProvider = async (ctx: Ctx, provider: Provider, previous: QuotaCheck | undefined) => {
  let report: ProviderQuotas;
  try {
    const outcome = await ctx.commands.execute(provider.command, { params: {} });
    if (outcome.ok && isSnapshot(outcome.value)) {
      report = { id: provider.id, label: provider.label, short: provider.short, ...outcome.value };
    } else if (!outcome.ok && outcome.code === "command_not_found") {
      report = unavailable(provider, `${provider.label} is not turned on in this project.`);
    } else {
      report = unavailable(provider, "Could not read quotas.");
    }
  } catch {
    ctx.signal?.throwIfAborted();
    report = unavailable(provider, "Could not read quotas.");
  }
  const lastReading = previous?.status === "available" ? previous : previous?.lastReading;
  const check: QuotaCheck = report.status !== "available" && lastReading ? { ...report, lastReading } : report;
  // Save first, then tell views to refetch. Views reload on the event and may read again, so an
  // unchanged answer emits nothing: otherwise a harness without data would be asked in a loop.
  await ctx.storage.collection<QuotaCheck>(SNAPSHOTS).put(provider.id, check);
  if (!sameReading(previous, check)) await ctx.events.emit(quotasChanged, { provider: provider.id });
  return check;
};

// Collapses simultaneous reads (meter and popover) into one harness call per provider.
const inFlight = new Map<string, Promise<QuotaCheck>>();

const readProvider = async (ctx: Ctx, provider: Provider, refresh: boolean) => {
  const cached = await ctx.storage.collection<QuotaCheck>(SNAPSHOTS).get(provider.id);
  if (!refresh && cached && isFresh(cached, Date.now())) return cached.lastReading ?? cached;
  const key = JSON.stringify([ctx.projectId, provider.id]);
  let pending = inFlight.get(key);
  if (!pending) {
    pending = fetchProvider(ctx, provider, cached).finally(() => inFlight.delete(key));
    inFlight.set(key, pending);
  }
  const check = await pending;
  return check.lastReading ?? check;
};

const savedSelection = async (ctx: Ctx) =>
  (await ctx.storage.collection<{ provider: string }>(SETTINGS).get(SELECTION))?.provider;

const attachIcon = (report: ProviderQuotas, provider: { icon?: string }) => ({ ...report, icon: provider.icon });

const sessionProvider = async (ctx: Ctx, sessionId?: string) => {
  if (!sessionId) return undefined;
  const agent = (await ctx.sessions.get(sessionId))?.agent;
  return providers.find(({ extensionId }) => agent?.startsWith(`${extensionId}.harness.`))?.id;
};

export const readQuotaStatus = async (ctx: Ctx, refresh = false, sessionId?: string): Promise<QuotaStatus> => {
  const [enabled, saved, active] = await Promise.all([
    enabledProviders(ctx, refresh),
    savedSelection(ctx),
    sessionProvider(ctx, sessionId),
  ]);
  const provider = chooseProvider(enabled, enabled.some(({ id }) => id === active) ? active : saved);
  const options = enabled.map(({ id, label }) => ({ id, label }));
  if (!provider) return { options };
  const report = await readProvider(ctx, provider, refresh);
  return { options, selected: attachIcon(await restoreMeterReading(ctx.storage, report), provider) };
};

export const readQuotaOverview = async (ctx: Ctx, refresh: boolean) => {
  const enabled = await enabledProviders(ctx, refresh);
  return Promise.all(enabled.map(async (provider) => attachIcon(await readProvider(ctx, provider, refresh), provider)));
};

export const selectProvider = async (ctx: Ctx, id: string): Promise<QuotaStatus> => {
  if (!providers.some((provider) => provider.id === id)) throw new Error(`Unknown provider: ${id}`);
  await ctx.storage.collection<{ provider: string }>(SETTINGS).put(SELECTION, { provider: id });
  await ctx.events.emit(quotasChanged, { provider: id });
  return readQuotaStatus(ctx);
};
