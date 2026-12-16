// Only labels entered in this workbench window and still matching live data
// may appear on the lock screen. Discard provenance on reload or eviction.
const labels = new Map<string, string>();
export const rememberSubmittedLabel = (type: "session" | "project", id: unknown, value: unknown) => {
  if (typeof id !== "string" || typeof value !== "string") return;
  const label = value.trim();
  if (!label || /[\p{Cc}\p{Bidi_Control}]/u.test(label)) return;
  labels.set(JSON.stringify([type, id]), label);
  if (labels.size > 512) labels.delete(labels.keys().next().value!);
};
export const submittedLabel = (type: "session" | "project", id: string, current: unknown) => {
  const label = labels.get(JSON.stringify([type, id]));
  if (!label || label !== current) return;
  const chars = Array.from(label);
  return chars.length <= 42 ? label : [...chars.slice(0, 22), "…", ...chars.slice(-17)].join("");
};
