import type { DesktopSignal, NotificationSettings } from "pstdio-api-contracts/desktop-notifications";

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
  const waiting = new Map<string, number>();
  const recent = new Map<string, number>();
  const allow = (
    signal: DesktopSignal,
    settings: NotificationSettings | null,
    focus: { focused: boolean; visible: boolean },
  ) => {
    const time = now();
    const starting = "phase" in signal && signal.phase === "start";
    const key = JSON.stringify([signal.projectId, signal.kind, signal.id, starting]);
    // A workbench can become visible during the five-second wait.
    if (starting && settings && suppress(settings, focus)) waiting.delete(signal.id);
    if (handled.has(key)) return false;
    remember(handled, key, time);
    if (!settings || settings.mode === "never") return false;
    if (suppress(settings, focus)) return false;
    if (signal.kind === "extension") return extensionAllowed(signal, settings, recent, time);
    if (!settings[signal.kind]) return false;
    if (!("phase" in signal)) return true;
    if (starting) {
      remember(waiting, signal.id, time);
      return false;
    }
    const started = waiting.get(signal.id);
    waiting.delete(signal.id);
    return started !== undefined && time - started < 15000;
  };
  return Object.assign(allow, { cancelPending: () => waiting.clear() });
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
