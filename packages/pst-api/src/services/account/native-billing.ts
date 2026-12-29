import { type BillingStatus, billingLinkSchema, billingStatusSchema } from "pst-sync-contracts";
import { AccountRequestError } from "./account-errors";
import { ManagerRequestDenied } from "./manager-client";
import type { createNativeCloudState } from "./native-cloud-state";
import { type DeviceReadIdentity, matchesDeviceAccount } from "./native-device-read";
import type { createNativeManagerCall } from "./native-manager-call";
import type { DeviceLogin } from "./native-store";

/** The subscription of the signed-in person. The Cloud service talks to the payment provider, and this host never does. */
export const createNativeBilling = (input: {
  current: () => Promise<DeviceLogin>;
  call: ReturnType<typeof createNativeManagerCall>;
  cloud: Pick<ReturnType<typeof createNativeCloudState>, "snapshot" | "teamStatus">;
  refresh: () => Promise<void>;
}) => {
  const request = async (
    path: string,
    refused: string,
    { body, expected, signal }: { body?: unknown; expected?: DeviceReadIdentity; signal?: AbortSignal },
  ) => {
    const login = await input.current();
    if (expected && !matchesDeviceAccount(login, expected))
      throw new AccountRequestError("The signed-in account changed");
    const result = await input
      .call(`/v1/billing${path}`, body, login.token, signal, login, true)
      .catch((error: unknown) => {
        if (!(error instanceof ManagerRequestDenied)) throw error;
        if (error.status === 404) return null;
        if (error.status === 409) throw new AccountRequestError(refused);
        if (error.status === 503)
          throw new AccountRequestError("The payment service is not available. Try again later.");
        throw error;
      });
    return { login, result };
  };

  const openPage = async (path: string, refused: string, expected?: DeviceReadIdentity) => {
    const { result } = await request(path, refused, { body: {}, expected });
    if (result === null) throw new AccountRequestError("This Cloud service has no payments");
    return billingLinkSchema.parse(result);
  };

  /** The last refresh found no Cloud access for this person, or for a team that they own. */
  const lacksCloud = (login: DeviceLogin) =>
    !input.cloud.snapshot(login)?.features?.relay ||
    input.cloud.teamStatus(login).teamAccounts?.some((team) => team.role === "owner" && !team.features.relay);

  const noSubscription = "This account has no subscription";
  return {
    /** Null means that this Cloud service has no payments, such as a self-hosted one. */
    async status(expected?: DeviceReadIdentity, signal?: AbortSignal): Promise<BillingStatus | null> {
      const { login, result } = await request("", noSubscription, { expected, signal });
      if (result === null) return null;
      const status = billingStatusSchema.parse(result);
      // Someone who just paid in the browser gets Cloud now, and not at the next scheduled refresh.
      if (status.state === "active" && lacksCloud(login)) await input.refresh();
      return status;
    },
    checkout: (expected?: DeviceReadIdentity) =>
      openPage("/checkout", "This account already has a subscription", expected),
    portal: (expected?: DeviceReadIdentity) => openPage("/portal", noSubscription, expected),
    async setCancellation(cancel: boolean, expected?: DeviceReadIdentity) {
      const { result } = await request("/cancellation", noSubscription, { body: { cancel }, expected });
      if (result === null) throw new AccountRequestError("This Cloud service has no payments");
      return billingStatusSchema.parse(result);
    },
  };
};
