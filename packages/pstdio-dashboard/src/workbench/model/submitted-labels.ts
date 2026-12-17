import { desktopLabel, desktopLabelDigest, desktopLabelStorage } from "pstdio-api-contracts";

interface LabelStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string, changedProperty: string): void;
}
let desktop: LabelStorage | undefined;
const memory = new Map<string, string>();
export const keepSubmittedLabelsIn = (storage?: LabelStorage) => {
  memory.clear();
  desktop = storage;
};

const read = (): Record<string, string> => {
  try {
    return JSON.parse(desktop?.getItem(desktopLabelStorage) ?? "{}") ?? {};
  } catch {
    return {};
  }
};

// Store only evidence of a submitted name. A changed or unknown name remains private.
export const rememberSubmittedLabel = (type: "session" | "project", id: unknown, value: unknown) => {
  if (typeof id !== "string" || typeof value !== "string") return;
  const label = value.trim();
  if (!label || /[\p{Cc}\p{Bidi_Control}]/u.test(label)) return;
  const key = JSON.stringify([type, id]);
  const digest = desktopLabelDigest(type, id, label);
  if (desktop) {
    desktop.setItem(desktopLabelStorage, JSON.stringify({ ...read(), [key]: digest }), key);
    return;
  }
  memory.set(key, digest);
  if (memory.size > 512) memory.delete(memory.keys().next().value!);
};
export const submittedLabel = (type: "session" | "project", id: string, current: unknown) => {
  if (typeof current !== "string") return;
  const key = JSON.stringify([type, id]);
  const digest = desktop ? read()[key] : memory.get(key);
  if (!digest || digest !== desktopLabelDigest(type, id, current)) return;
  return desktopLabel(current);
};
