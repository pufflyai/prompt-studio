type Failure = Record<string, unknown> & { webviewId: string; message: string };

const isFailure = (value: unknown): value is Failure =>
  !!value &&
  typeof value === "object" &&
  "webviewId" in value &&
  typeof value.webviewId === "string" &&
  "message" in value &&
  typeof value.message === "string";

export const isWebviewFailure = (error: Record<string, unknown>) =>
  error.code === "extension_webview_build_failed" && isFailure(error);

// Keep the most recent error in the original fields for the health panel.
// A source-level error remains primary until an explicit source refresh.
export const webviewFailures = (error: unknown) => {
  if (!error || typeof error !== "object") return [];
  const others =
    "otherWebviewFailures" in error && Array.isArray(error.otherWebviewFailures)
      ? error.otherWebviewFailures.filter(isFailure)
      : [];
  if (!("code" in error) || error.code !== "extension_webview_build_failed" || !isFailure(error)) return others;
  const { otherWebviewFailures: _, ...primary } = error;
  return [primary, ...others];
};

export const updateWebviewFailure = (
  error: Record<string, unknown> | null,
  viewId: string,
  failure?: Record<string, unknown>,
) => {
  const remaining = webviewFailures(error).filter((item) => item.webviewId !== viewId);
  if (failure && isFailure(failure)) remaining.unshift(failure);
  const { otherWebviewFailures: _, ...source } = error ?? {};
  const primary = error && !isWebviewFailure(error) ? source : remaining.shift();
  if (!primary) return null;
  return remaining.length ? { ...primary, otherWebviewFailures: remaining } : primary;
};
