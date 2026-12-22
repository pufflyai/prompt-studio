import type { createPersonalIdentity } from "./identity";

/** Read the principal and its invalidation lease from the same accepted identity revision. */
export const readPersonalPrincipal = async (
  identity: ReturnType<typeof createPersonalIdentity>,
  signal?: AbortSignal,
) => {
  for (;;) {
    signal?.throwIfAborted();
    identity.signal.throwIfAborted();
    const revision = identity.revision.id;
    const lifetime = identity.signal;
    const login = await identity.read();
    signal?.throwIfAborted();
    identity.signal.throwIfAborted();
    if (identity.revision.id === revision && !lifetime.aborted) return { login, revision, signal: lifetime };
  }
};
