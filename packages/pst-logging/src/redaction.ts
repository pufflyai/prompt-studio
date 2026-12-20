export const REDACTED = "[Redacted]";
const SENSITIVE_TEXT_PATTERNS = [
  /(\bbearer\s+)[A-Za-z0-9._~+/=-]+/gi,
  /(\b(?:pst(?:dio)?_(?:api|automation|invocation)_token|authorization|api[_-]?token|access[_-]?token|refresh[_-]?token|token|password|secret)\b\s*[:=]\s*)[^\s,;&]+/gi,
  /([?&](?:api[_-]?token|access[_-]?token|refresh[_-]?token|token|password|secret)=)[^&#\s]*/gi,
  /(--(?:api[_-]?token|token|password|secret)\s+)[^\s]+/gi,
] as const;
export const redactSensitiveText = (value: string, secrets: string[] = [], limit = Infinity) => {
  const prefix = value.slice(0, limit);
  const ends = new Uint32Array(prefix.length);
  // Match against the original input so overlapping matches cannot hide each other.
  for (const pattern of SENSITIVE_TEXT_PATTERNS) {
    for (const match of prefix.matchAll(pattern)) {
      const start = match.index + match[1].length;
      if (start < prefix.length) ends[start] = Math.max(ends[start], match.index + match[0].length);
    }
  }
  for (const secret of new Set(secrets)) {
    if (!secret || secret.length > value.length) continue;
    // A literal can begin inside the diagnostic and finish beyond its cutoff.
    const window = value.slice(0, prefix.length + secret.length - 1);
    for (let start = window.indexOf(secret); start >= 0; start = window.indexOf(secret, start + 1)) {
      ends[start] = Math.max(ends[start], Math.min(prefix.length, start + secret.length));
    }
  }
  let redacted = "";
  for (let index = 0; index < prefix.length && redacted.length < limit; ) {
    let end = ends[index];
    if (end <= index) {
      redacted += prefix[index++];
      continue;
    }
    while (++index < end) end = Math.max(end, ends[index]);
    redacted += REDACTED.slice(0, limit - redacted.length);
  }
  return redacted;
};
