import {
  type BillingStatus,
  billingLinkSchema,
  billingSeatsQuoteSchema,
  billingSeatsResultSchema,
  billingStatusSchema,
} from "pst-sync-contracts";
import { AccountRequestError } from "./account-errors";
import { ManagerRequestDenied } from "./manager-client";
import type { createNativeCloudState } from "./native-cloud-state";
import { type DeviceReadIdentity, matchesDeviceAccount } from "./native-device-read";
import type { createNativeManagerCall } from "./native-manager-call";
import type { DeviceLogin } from "./native-store";

/** Why the Cloud service refused a request, by the status that it answered. */
const reasons = new Map([
  [402, "The payment was not completed. Go back to the seats you already paid for first, then add more."],
  [422, "Everyone in your teams needs a seat"],
  [423, "Another change to your seats is not finished yet. Try again in a moment."],
  [503, "The payment service is not available. Try again later."],
]);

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
        const reason = error.status === 409 ? refused : reasons.get(error.status);
        if (reason) throw new AccountRequestError(reason);
        throw error;
      });
    return { login, result };
  };

  const requirePayments = async (...input: Parameters<typeof request>) => {
    const { result } = await request(...input);
    if (result === null) throw new AccountRequestError("This Cloud service has no payments");
    return result;
  };

  /** The last refresh found no Cloud access for this person, or for a team that they own. */
  const lacksCloud = (login: DeviceLogin) =>
    !input.cloud.snapshot(login)?.features?.relay ||
    input.cloud.teamStatus(login).teamAccounts?.some((team) => team.role === "owner" && !team.features.relay);

  const noSubscription = "This account has no subscription";
  const notPaid = "Only a paid subscription can change its seats";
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
    checkout: async (seats: number, expected?: DeviceReadIdentity) =>
      billingLinkSchema.parse(
        await requirePayments("/checkout", "This account already has a subscription", { body: { seats }, expected }),
      ),
    portal: async (expected?: DeviceReadIdentity) =>
      billingLinkSchema.parse(await requirePayments("/portal", noSubscription, { body: {}, expected })),
    quoteSeats: async (seats: number, expected?: DeviceReadIdentity, signal?: AbortSignal) =>
      billingSeatsQuoteSchema.parse(await requirePayments(`/seats?seats=${seats}`, notPaid, { expected, signal })),
    setSeats: async (seats: number, expected?: DeviceReadIdentity) =>
      billingSeatsResultSchema.parse(await requirePayments("/seats", notPaid, { body: { seats }, expected })),
    async setCancellation(cancel: boolean, expected?: DeviceReadIdentity) {
      return billingStatusSchema.parse(
        await requirePayments("/cancellation", noSubscription, { body: { cancel }, expected }),
      );
    },
  };
};
