import { redactSensitiveText } from "./redaction";

export const errorDetails = (error: unknown, secrets: string[] = []) => {
  const seen = new Set<object>();
  const safe = (text: string) => redactSensitiveText(text, secrets, 8192);
  const result: Record<string, unknown> = {};
  let target = result;
  let current = error;
  try {
    for (let depth = 0; depth < 32; depth++) {
      if (!current || typeof current !== "object") {
        target.message = safe(String(current));
        break;
      }
      if (seen.has(current)) {
        target.message = "[Circular]";
        break;
      }
      seen.add(current);
      const item = current as Record<string, unknown>;
      target.message = safe(typeof item.message === "string" ? item.message : "Unknown error");
      for (const key of ["name", "stack", "code"]) {
        const value = item[key];
        if (typeof value === "string") target[key] = safe(value);
        if (typeof value === "number") target[key] = value;
      }
      if (item.cause === undefined || depth === 31) break;
      current = item.cause;
      const cause = {};
      target.cause = cause;
      target = cause;
    }
  } catch {
    target.message = "[Unreadable error]";
  }
  return result;
};
