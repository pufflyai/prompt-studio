// The host is saturated or reloading extensions. The target may already have admitted the
// request, so callers keep it pending and back off instead of retrying right away.
export const hostBusyCodes = new Set([
  "extension_overloaded",
  "extension_runtime_generation_stale",
  "extension_runtime_load_failed",
]);
export const isHostBusy = (error: unknown) =>
  !!error && typeof error === "object" && "code" in error && hostBusyCodes.has(error.code as string);
