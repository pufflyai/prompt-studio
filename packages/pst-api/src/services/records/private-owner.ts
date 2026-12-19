import type { createPersonalIdentity } from "../personal-history/identity";
import { readPersonalPrincipal } from "../personal-history/principal";

/** Active adoption/preference authority; durable entity claims have their own journal owner. */
export const readPrivateRecordOwner = async (
  identity: ReturnType<typeof createPersonalIdentity>,
  signal?: AbortSignal,
) => {
  const principal = await readPersonalPrincipal(identity, signal);
  if (!principal.login) return undefined;
  return {
    owner: { managerOrigin: principal.login.managerOrigin, accountId: principal.login.accountId },
    signal: principal.signal,
  };
};
