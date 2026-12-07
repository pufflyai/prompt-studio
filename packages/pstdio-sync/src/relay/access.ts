import { managedExtensionHostHeader, type managedExtensionHostVersion } from "pstdio-sync-contracts";
import { fetchWithBackoff, serviceAddress, serviceUrl } from "./http";
import { fetchWithInactivity } from "./inactivity-response";

/**
 * How far the manager's clock is ahead of this device's, from the response's Date header. Access expiry is in
 * the manager's clock; a device clock that is off would otherwise keep a token the relay already expired. The
 * header has second precision, so a smaller difference is treated as none.
 */
const clockSkew = (response: Response) => {
  const skew = Date.parse(response.headers.get("date") ?? "") - Date.now();
  return Number.isFinite(skew) && Math.abs(skew) > 5_000 ? skew : 0;
};

export type RelayAccess = { token: string; expiresAt: string; canPublish?: boolean };

export const createRelayAccess = (input: {
  managerOrigin: string;
  renewalGrant: string;
  workbenchId: string;
  accountId?: string;
  userId?: string;
  grantId?: string;
  managedExtensions?: typeof managedExtensionHostVersion;
  signal: AbortSignal;
  /** Called when the manager rejects the renewal credential. */
  denied?: () => void;
}) => {
  const address = serviceAddress(input.managerOrigin);
  let access: RelayAccess | undefined;
  let renewing: Promise<RelayAccess> | undefined;
  const renew = async () => {
    const response = await fetchWithBackoff(
      () =>
        fetchWithInactivity(
          serviceUrl(address, "/v1/environment-access"),
          {
            method: "POST",
            signal: input.signal,
            headers: {
              authorization: `Bearer ${input.renewalGrant}`,
              "content-type": "application/json",
              ...(input.managedExtensions && { [managedExtensionHostHeader]: input.managedExtensions }),
            },
            body: JSON.stringify({
              workbenchId: input.workbenchId,
              ...(input.userId && input.userId !== input.accountId && { accountId: input.accountId }),
              ...(input.grantId && { grantId: input.grantId }),
            }),
          },
          { signal: input.signal, inactivityMs: 30_000 },
        ),
      input.signal,
    );
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 401) input.denied?.();
      throw new Error("Environment renewal unavailable");
    }
    const skew = clockSkew(response);
    const body = (await response.json()) as { token?: unknown; expiresAt?: unknown; canPublish?: unknown };
    if (typeof body.token !== "string" || !body.token || typeof body.expiresAt !== "string")
      throw new Error("Invalid environment access");
    const issued = Date.parse(body.expiresAt);
    // A proxy with a wrong clock must not make fresh access look expired: then trust the expiry as given.
    const expires = issued - skew > Date.now() ? issued - skew : issued;
    if (!Number.isFinite(expires) || expires <= Date.now()) throw new Error("Expired environment access");
    return {
      token: body.token,
      expiresAt: new Date(expires).toISOString(),
      ...(typeof body.canPublish === "boolean" && { canPublish: body.canPublish }),
    };
  };
  const read = async () => {
    input.signal.throwIfAborted();
    if (access && Date.now() < Date.parse(access.expiresAt)) return access;
    renewing ??= renew();
    try {
      access = await renewing;
      return access;
    } finally {
      renewing = undefined;
    }
  };
  /** Forget cached access the relay refused, so the next read renews it. */
  const discard = () => {
    access = undefined;
  };
  return Object.assign(read, { discard });
};
