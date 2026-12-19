import type { InvocationScope } from "pstdio-extensions";

/** Presentation reads stop on invocation disposal even when admitted work retains ctx.signal. */
export const resourceReadSignal = (scope?: InvocationScope) => {
  return scope?.readSignal;
};
