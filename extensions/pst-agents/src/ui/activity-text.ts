// Older automated replies combined Activity and Slack in a single JSON object.
// Only unwrap that report format. Keep the underlying session and custom data intact.
export function activityText({ text, truncated }: { text: string; truncated?: boolean }, automated?: boolean) {
  if (!automated) return text;
  const body = text
    .trim()
    .replace(/^\x60{3}(?:json)?\s*/i, "")
    .replace(/\s*\x60{3}$/, "");
  if (!body.startsWith("{")) return text;
  try {
    if (truncated) {
      // Skip a leading Slack field, then decode only complete characters of the Activity string.
      const content = body.replace(/^\{\s*"channel"\s*:\s*(?:null|"(?:[^"\\]|\\.)*")\s*,/, "{");
      const prefix = /^\{\s*"activity"\s*:\s*"((?:[^"\\]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*)/.exec(content);
      if (prefix) {
        const rest = content.slice(prefix[0].length);
        // Keep custom results when the preview includes fields outside the old report.
        if (rest.startsWith('"') && !/^"\s*,\s*"channel"\s*:/.test(rest)) return text;
        return JSON.parse(`"${prefix[1]}"`) as string;
      }
    }
    const report = JSON.parse(body);
    if (
      typeof report.activity === "string" &&
      Object.keys(report).every((key) => key === "activity" || key === "channel")
    )
      return report.activity;
  } catch {
    // Ordinary Markdown may also start with a brace.
  }
  return text;
}
