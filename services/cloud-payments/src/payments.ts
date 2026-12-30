import {
  connectManager,
  createAccountProfileReader,
  type ManagerAuthentication,
  type ManagerExtension,
} from "pst-account-manager/extension";
import { createBilling, startBillingSync } from "./billing";
import { billingHttp } from "./billing-http";
import { type BillingConfig, createStripeBilling } from "./billing-stripe";
import { coveredBySubscription } from "./coverage";
import { placesToInvite, requirePlaceToInvite, requireSeatsToOwn, requireSeatToJoin } from "./seats";

interface PaymentsInput {
  billing: BillingConfig;
  databaseUrl: string;
  /** The public address of the service. */
  origin: string;
  microsoftClientId?: string;
}

// Requests to the payment provider must not hold up the manager, so payments have their own few connections.
const connections = 2;

/** Sells Cloud seats on a service that runs the account manager. */
export const createPayments = (
  input: PaymentsInput,
  auth: { devices: Pick<ManagerAuthentication["devices"], "identity"> },
) => {
  const connection = connectManager(input.databaseUrl, connections);
  const billing = createBilling(
    connection.db,
    createStripeBilling(input.billing, input.origin),
    createAccountProfileReader(input.microsoftClientId),
    `${input.origin}/v1/billing/return`,
  );
  return {
    billing,
    rules: {
      hasCloud: coveredBySubscription,
      placesToInvite,
      requirePlaceToInvite,
      requirePlaceToJoin: requireSeatToJoin,
      requirePlacesToOwn: requireSeatsToOwn,
    },
    http: billingHttp(billing, auth.devices),
    start(report) {
      const stopSync = startBillingSync(billing, () => report("billing_sync_failed"));
      return async () => {
        await stopSync();
        await connection.close();
      };
    },
    close: connection.close,
  } satisfies ManagerExtension & Record<string, unknown>;
};
