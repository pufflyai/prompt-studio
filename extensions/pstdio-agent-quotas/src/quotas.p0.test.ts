import { expect, test } from "bun:test";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import { forecastLimit, formatResetIn, headlineLimits, limitSeverity, remainingColor } from "./format";
import { saveQuotaHistory } from "./quota-history";
import {
  chooseProvider,
  isFresh,
  isSnapshot,
  pickEnabled,
  providers,
  readQuotaOverview,
  readQuotaStatus,
  sameReading,
} from "./quotas";
import type { ProviderQuotas } from "./shared";

const now = Date.parse("2026-11-27T12:00:00Z");
const claude: ProviderQuotas = {
  id: "harness-claude-code",
  label: "Claude Code",
  short: "Claude",
  status: "available",
  checkedAt: new Date(now - 60_000).toISOString(),
  limits: [
    {
      id: "five_hour",
      label: "5-hour window",
      remainingPercent: 62,
      windowMinutes: 300,
      resetsAt: "2026-11-27T14:14:00Z",
    },
    { id: "seven_day_opus", label: "Opus weekly", remainingPercent: 90, windowMinutes: 10080 },
    { id: "seven_day", label: "Weekly", remainingPercent: 15, windowMinutes: 10080, resetsAt: "2026-11-30T16:00:00Z" },
  ],
};

test("headline picks the 5-hour and the general weekly window", () => {
  const { session, weekly } = headlineLimits(claude);
  expect(session?.remainingPercent).toBe(62);
  expect(weekly?.id).toBe("seven_day");
});

test("colors warn when little is left", () => {
  expect(remainingColor({ id: "x", label: "x", remainingPercent: 50 }, now)).toBe("fg.muted");
  expect(remainingColor({ id: "x", label: "x", remainingPercent: 15 }, now)).toBe("fg.warning");
  expect(remainingColor({ id: "x", label: "x", remainingPercent: 3 }, now)).toBe("fg.error");
});

test("reset countdown", () => {
  expect(formatResetIn("2026-11-27T14:14:00Z", now)).toBe("2h 14m");
  expect(formatResetIn("2026-11-30T16:00:00Z", now)).toBe("3d 4h");
  expect(formatResetIn("2026-11-27T11:00:00Z", now)).toBe("now");
  expect(formatResetIn(undefined, now)).toBeUndefined();
});

test("quota readings expire after one minute, including readings without data", () => {
  const empty = { ...claude, status: "unavailable" as const, limits: [] };
  expect(isFresh(claude, now - 1)).toBe(true);
  expect(isFresh(claude, now)).toBe(false);
  expect(isFresh(empty, now - 1)).toBe(true);
  expect(isFresh(empty, now)).toBe(false);
  expect(isFresh(undefined, now)).toBe(false);
});

test("a repeated answer is not a change", () => {
  expect(sameReading(claude, { ...claude, checkedAt: new Date(now + 1).toISOString() })).toBe(true);
  expect(sameReading(claude, { ...claude, limits: claude.limits.slice(1) })).toBe(false);
  expect(sameReading(undefined, claude)).toBe(false);
});

test("validates harness output", () => {
  expect(isSnapshot({ status: "available", checkedAt: claude.checkedAt, limits: claude.limits })).toBe(true);
  expect(isSnapshot({ status: "available", checkedAt: claude.checkedAt, limits: [{ id: 1 }] })).toBe(false);
  expect(isSnapshot(null)).toBe(false);
});

test("selection keeps the saved provider while it is on, otherwise the first one on", () => {
  const on = [{ id: "harness-claude-code" }, { id: "harness-codex" }];
  expect(chooseProvider(on, "harness-codex")?.id).toBe("harness-codex");
  expect(chooseProvider(on, "harness-pi")?.id).toBe("harness-claude-code");
  expect(chooseProvider(on, undefined)?.id).toBe("harness-claude-code");
  expect(chooseProvider([], "harness-codex")).toBeUndefined();
});

test("every provider calls its harness's quotas command", () => {
  expect(providers.map((provider) => provider.extensionId)).toEqual([
    "pstdio.harness-claude-code",
    "pstdio.harness-codex",
    "pstdio.harness-copilot",
    "pstdio.harness-open-code",
    "pstdio.harness-pi",
  ]);
});

// A 5-hour window that started 2.5 hours ago (half elapsed).
const halfway = (remainingPercent: number) => ({
  id: "five_hour",
  label: "5-hour window",
  remainingPercent,
  windowMinutes: 300,
  resetsAt: new Date(now + 150 * 60_000).toISOString(),
});

test("forecast projects the current pace to the reset", () => {
  expect(forecastLimit(halfway(70), now, now)?.projectedPercent).toBeCloseTo(60);
  expect(forecastLimit(halfway(70), now, now)?.runsOutAt).toBeUndefined();
  // 60% used in half the window: on pace for 120%, out at 5/6 of the window.
  const fast = forecastLimit(halfway(40), now, now)!;
  expect(fast.projectedPercent).toBeCloseTo(120);
  expect(fast.runsOutAt).toBe(now + 100 * 60_000);
});

test("forecast waits for a tenth of the window and needs reset and length", () => {
  const early = { ...halfway(50), resetsAt: new Date(now + 290 * 60_000).toISOString() };
  expect(forecastLimit(early, now, now)).toBeUndefined();
  expect(forecastLimit({ ...halfway(50), resetsAt: undefined }, now, now)).toBeUndefined();
  expect(forecastLimit({ ...halfway(50), windowMinutes: undefined }, now, now)).toBeUndefined();
});

test("severity turns orange when on pace to run out, red when well before the reset", () => {
  expect(limitSeverity(halfway(70), now, now)).toBe("ok");
  expect(limitSeverity(halfway(48), now, now)).toBe("warning"); // 104%
  expect(limitSeverity(halfway(30), now, now)).toBe("error"); // 140%
  expect(limitSeverity(halfway(4), now, now)).toBe("error");
});

test("a reading is stale once any of its windows has reset", () => {
  const reset = {
    ...claude,
    checkedAt: new Date(now - 10_000).toISOString(),
    limits: [{ ...claude.limits[0]!, resetsAt: new Date(now - 1_000).toISOString() }],
  };
  expect(isFresh(reset, now)).toBe(false);
});

test("a slow or failed extension listing keeps the last known harnesses", () => {
  const saved = { ids: ["pstdio.harness-claude-code", "pstdio.harness-codex"], checkedAt: new Date(now).toISOString() };
  const ids = (list: { id: string }[]) => list.map((provider) => provider.id);
  expect(ids(pickEnabled(undefined, saved))).toEqual(["harness-claude-code", "harness-codex"]);
  expect(ids(pickEnabled(["pstdio.harness-pi"], saved))).toEqual(["harness-pi"]);
  expect(pickEnabled(undefined, undefined)).toEqual([]);
});

test("the forecast keeps the pace of the reading as the clock moves on", () => {
  // Read at `now` with 60% used halfway through: 120%. Four minutes later the same reading still says 120%.
  expect(forecastLimit(halfway(40), now, now + 4 * 60_000)?.projectedPercent).toBeCloseTo(120);
  expect(limitSeverity(halfway(40), now, now + 4 * 60_000)).toBe("warning");
  // Once the window has reset, an old reading projects nothing.
  expect(forecastLimit(halfway(40), now, now + 151 * 60_000)).toBeUndefined();
});

test("model-specific weekly windows never stand in for the general weekly one", () => {
  const modelOnly = { ...claude, limits: claude.limits.filter((limit) => limit.id !== "seven_day") };
  expect(headlineLimits(modelOnly).weekly).toBeUndefined();
  const scoped = { id: "model_scoped.Opus", label: "Opus weekly", remainingPercent: 50, windowMinutes: 10080 };
  expect(headlineLimits({ ...claude, limits: [scoped] }).weekly).toBeUndefined();
  const tagged = {
    id: "x.secondary",
    label: "Weekly",
    remainingPercent: 50,
    windowMinutes: 10080,
    modelFamily: "opus",
  };
  expect(headlineLimits({ ...claude, limits: [tagged] }).weekly).toBeUndefined();
  // Other harnesses name their general weekly window differently; the length still finds it.
  const codex = { id: "codex.secondary", label: "codex · Weekly", remainingPercent: 10, windowMinutes: 10080 };
  expect(headlineLimits({ ...claude, limits: [codex] }).weekly?.id).toBe("codex.secondary");
});

// A host for readQuotaStatus: in-memory storage, a counted harness command and recorded events.
const fakeHost = (answer: () => unknown) => {
  const calls = { harness: 0, events: 0 };
  const ctx = {
    storage: createMemoryStorage(),
    commands: {
      execute: async () => {
        calls.harness++;
        return { ok: true, value: answer() };
      },
    },
    events: { emit: async () => void calls.events++ },
    extensions: {
      list: async () => ({ extensions: [{ extensionId: "pstdio.harness-codex", enabled: true, status: "loaded" }] }),
    },
  };
  return { ctx: ctx as unknown as Parameters<typeof readQuotaStatus>[0], calls };
};

test("a harness without data is asked once per minute, and repeating it emits nothing", async () => {
  const { ctx, calls } = fakeHost(() => ({ status: "unavailable", checkedAt: new Date().toISOString(), limits: [] }));
  // The first read stores the answer and announces it; views reload on that event and read again.
  expect((await readQuotaStatus(ctx)).selected?.status).toBe("unavailable");
  expect(calls).toEqual({ harness: 1, events: 1 });
  // The reload is answered from storage: no harness call and no event, so the cycle stops.
  await readQuotaStatus(ctx);
  await readQuotaStatus(ctx);
  expect(calls).toEqual({ harness: 1, events: 1 });
  // An explicit refresh asks again, but the same answer is not announced as a change.
  await readQuotaStatus(ctx, true);
  expect(calls).toEqual({ harness: 2, events: 1 });
});

test("failed refreshes keep the last reading across views until recovery without writing false history", async () => {
  const checkedAt = new Date(Date.now() - 2 * 3600000).toISOString();
  const limits = [{ id: "weekly", label: "Weekly", remainingPercent: 0 }];
  const success = { status: "available", checkedAt, limits };
  let answer: object = success;
  const { ctx, calls } = fakeHost(() => answer);
  const initial = await readQuotaStatus(ctx);
  const before = await saveQuotaHistory(ctx.storage, [initial.selected!]);
  answer = { status: "unavailable", checkedAt: new Date().toISOString(), limits: [], message: "Timed out" };
  expect(await readQuotaStatus(ctx, true)).toEqual(initial);
  const overview = await saveQuotaHistory(ctx.storage, await readQuotaOverview(ctx, false));
  expect(overview).toEqual(before);
  expect(overview[0]?.limits[0]?.history).toEqual([{ at: checkedAt, usedPercent: 100 }]);
  expect(calls).toEqual({ harness: 2, events: 2 });
  expect(await readQuotaStatus(ctx, true)).toEqual(initial);
  expect(calls.events).toBe(2);
  answer = { ...success, checkedAt: new Date().toISOString(), limits: [{ ...limits[0], remainingPercent: 63 }] };
  expect((await readQuotaStatus(ctx, true)).selected).toMatchObject(answer);
  expect(calls.events).toBe(3);
});

test("an empty success cannot erase a reading or stop the next automatic refresh", async () => {
  const limits = [{ id: "weekly", label: "Weekly", remainingPercent: 41 }];
  const current = new Date().toISOString();
  let answer = { status: "available", checkedAt: current, limits };
  const { ctx } = fakeHost(() => answer);
  const initial = await readQuotaStatus(ctx);
  answer = { ...answer, limits: [] };
  expect(await readQuotaStatus(ctx, true)).toEqual(initial);
  answer = { status: "unavailable", checkedAt: new Date(Date.now() - 61_000).toISOString(), limits: [] };
  expect(await readQuotaStatus(ctx, true)).toEqual(initial);
  answer = { status: "available", checkedAt: current, limits: [{ ...limits[0]!, remainingPercent: 32 }] };
  expect((await readQuotaStatus(ctx)).selected).toMatchObject(answer);
});

test("the meter and dashboard recover an erased snapshot from the newest saved observation", async () => {
  const { ctx } = fakeHost(() => ({ status: "unavailable", checkedAt: new Date().toISOString(), limits: [] }));
  const first = { ...claude, id: "harness-codex", checkedAt: "2026-11-25T10:00:00Z" };
  const latest = { ...first, checkedAt: "2026-11-25T11:00:00Z", limits: [first.limits[0]!, first.limits[2]!] };
  await saveQuotaHistory(ctx.storage, [first], Date.parse(first.checkedAt));
  await saveQuotaHistory(ctx.storage, [latest], Date.parse(latest.checkedAt));
  const [overview] = await saveQuotaHistory(ctx.storage, await readQuotaOverview(ctx, false), now + 30 * 86400000);
  const { selected } = await readQuotaStatus(ctx);
  for (const report of [overview, selected]) {
    expect(report?.status).toBe("available");
    expect(report?.checkedAt).toBe(latest.checkedAt);
    expect(report?.limits.map(({ remainingPercent }) => remainingPercent).sort()).toEqual([15, 62]);
  }
  expect(overview?.limits[0]?.history).toHaveLength(2);
});

test("even a prolonged outage keeps the last snapshot until the harness returns new readings", async () => {
  const checkedAt = new Date(Date.now() - 9 * 86400000).toISOString();
  const { ctx } = fakeHost(() => ({ status: "available", checkedAt, limits: claude.limits }));
  await readQuotaStatus(ctx);
  ctx.commands.execute = async () => {
    throw new Error("Offline");
  };
  const { selected } = await readQuotaStatus(ctx, true);
  expect(selected?.limits).toEqual(claude.limits);
  expect(selected?.checkedAt).toBe(checkedAt);
});

test("a harness that stops reporting quotas still shows its last reading", async () => {
  let answer = { status: "available", checkedAt: new Date().toISOString(), limits: claude.limits };
  const { ctx } = fakeHost(() => answer);
  await readQuotaStatus(ctx);
  answer = { ...answer, status: "unsupported", limits: [] };
  const { selected } = await readQuotaStatus(ctx, true);
  expect(selected?.status).toBe("available");
  expect(selected?.limits).toEqual(claude.limits);
});

test("a session's harness takes precedence without changing the saved status-bar selection", async () => {
  const { ctx } = fakeHost(() => ({ status: "unavailable", checkedAt: new Date().toISOString(), limits: [] }));
  ctx.extensions!.list = (async () => ({
    extensions: [
      { extensionId: "pstdio.harness-claude-code", enabled: true, status: "loaded" },
      { extensionId: "pstdio.harness-codex", enabled: true, status: "loaded" },
    ],
  })) as NonNullable<typeof ctx.extensions>["list"];
  ctx.sessions = {
    get: async () => ({ agent: "pstdio.harness-codex.harness.codex" }),
  } as unknown as typeof ctx.sessions;
  expect((await readQuotaStatus(ctx, false, "session-1")).selected?.id).toBe("harness-codex");
  expect((await readQuotaStatus(ctx)).selected?.id).toBe("harness-claude-code");
});

test("the quota overview includes every enabled harness with its installed icon, even without a quota reading", async () => {
  const { ctx, calls } = fakeHost(() => ({ status: "unsupported", checkedAt: new Date().toISOString(), limits: [] }));
  ctx.extensions!.list = (async () => ({
    extensions: [
      { extensionId: "pstdio.harness-claude-code", enabled: true, status: "loaded", icon: "sparkles" },
      { extensionId: "pstdio.harness-codex", enabled: true, status: "loaded", icon: "terminal" },
      { extensionId: "pstdio.harness-pi", enabled: false, status: "loaded", icon: "pi" },
    ],
  })) as NonNullable<typeof ctx.extensions>["list"];
  const reports = await readQuotaOverview(ctx, false);
  expect(reports.map(({ id, icon, status }) => [id, icon, status])).toEqual([
    ["harness-claude-code", "sparkles", "unsupported"],
    ["harness-codex", "terminal", "unsupported"],
  ]);
  await readQuotaOverview(ctx, false);
  expect(calls.harness).toBe(2);
});
