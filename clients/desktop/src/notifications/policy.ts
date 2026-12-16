import type { DesktopSignal, NotificationSettings } from "pstdio-api-contracts";

// Apply only the changes made in this window. A stale copy must not restore a revoked grant.
export const mergeNotificationSettings = (
  current: NotificationSettings | null,
  previous: NotificationSettings | null,
  next: NotificationSettings,
) => {
  if (!current) return next;
  if (!previous) return current;
  const merged = { ...current };
  for (const key of ["question", "approval", "failure", "success", "sound"] as const)
    if (previous[key] !== next[key]) merged[key] = next[key];
  if (previous.mode !== next.mode) merged.mode = next.mode;
  const grants = new Set(current.extensions);
  for (const id of previous.extensions) if (!next.extensions.includes(id)) grants.delete(id);
  for (const id of next.extensions) if (!previous.extensions.includes(id)) grants.add(id);
  merged.extensions = [...grants];
  return merged;
};

const remember = (map: Map<string, number>, key: string, time: number) => {
  map.delete(key);
  map.set(key, time);
  if (map.size > 2048) map.delete(map.keys().next().value!);
};

const suppress = (settings: NotificationSettings, focus: { focused: boolean; visible: boolean }) =>
  focus.focused && (settings.mode === "background" || (settings.mode === "away" && focus.visible));

// One policy per desktop process, shared by every project window.
export const createNotificationPolicy = (now = Date.now) => {
  const handled = new Map<string, number>();
  const waits = { question: new Map<string, number>(), approval: new Map<string, number>() };
  const recent = new Map<string, number>();
  const allow = (
    signal: DesktopSignal,
    settings: NotificationSettings | null,
    focus: { focused: boolean; visible: boolean },
  ) => {
    const time = now();
    const starting = "phase" in signal && signal.phase === "start";
    const category = signal.kind === "success" || signal.kind === "failure" ? "outcome" : signal.kind;
    const key = JSON.stringify([signal.projectId, category, signal.id, starting]);
    // A workbench can become visible during the five-second wait.
    if (starting && settings && suppress(settings, focus)) waits[signal.kind].delete(signal.id);
    if (handled.has(key)) return false;
    remember(handled, key, time);
    if (!settings || settings.mode === "never") return false;
    if (suppress(settings, focus)) return false;
    if (signal.kind === "extension") return !focus.visible && extensionAllowed(signal, settings, recent, time);
    return sessionAllowed(signal, settings, waits, time);
  };
  return Object.assign(allow, {
    cancelPending: (next?: NotificationSettings) => {
      if (!next?.question || next.mode === "never") waits.question.clear();
      if (!next?.approval || next.mode === "never") waits.approval.clear();
    },
  });
};

const extensionAllowed = (
  signal: Extract<DesktopSignal, { kind: "extension" }>,
  settings: NotificationSettings,
  recent: Map<string, number>,
  time: number,
) => {
  if (!settings.extensions.includes(signal.sourceId)) return false;
  const source = `${JSON.stringify(signal.sourceId)}/`;
  const dedupe = source + JSON.stringify([signal.projectId, signal.dedupeKey]);
  let count = 0;
  for (const [id, sent] of recent) {
    if (time - sent >= 60000) recent.delete(id);
    else if (id.startsWith(source)) count++;
  }
  if (recent.has(dedupe) || count >= 5) return false;
  remember(recent, dedupe, time);
  return true;
};

const sessionAllowed = (
  signal: Exclude<DesktopSignal, { kind: "extension" }>,
  settings: NotificationSettings,
  waits: Record<"question" | "approval", Map<string, number>>,
  time: number,
) => {
  if (!settings[signal.kind]) return false;
  if (!("phase" in signal)) return true;
  const waiting = waits[signal.kind];
  if (signal.phase === "start") {
    remember(waiting, signal.id, time);
    return false;
  }
  const started = waiting.get(signal.id);
  waiting.delete(signal.id);
  return started !== undefined && time - started < 15000;
};
