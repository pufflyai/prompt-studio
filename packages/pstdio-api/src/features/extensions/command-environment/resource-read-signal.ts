import type { InvocationScope } from "pstdio-extensions";

/** Presentation reads stop on invocation disposal even when admitted work retains ctx.signal. */
export const resourceReadSignal = (scope?: InvocationScope) => {
  if (!scope) return undefined;
  const reads = new AbortController();
  scope.register(() => reads.abort());
  return AbortSignal.any([scope.signal, reads.signal]);
};
