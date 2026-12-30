import {
  type CloudRules,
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
  microsoftClientId?: string;
}

// Payments must not take connections from key renewal.
const connections = 2;

export const paymentRules: CloudRules = {
  hasCloud: coveredBySubscription,
  placesToInvite,
  requirePlaceToInvite,
  requirePlaceToJoin: requireSeatToJoin,
  requirePlacesToOwn: requireSeatsToOwn,
};

/** Sells Cloud seats on a service that runs the account manager. */
export const createPayments = (
  input: PaymentsInput,
  auth: Pick<ManagerAuthentication, "origin"> & { devices: Pick<ManagerAuthentication["devices"], "identity"> },
) => {
  const connection = connectManager(input.databaseUrl, connections);
  const billing = createBilling(
    connection.db,
    createStripeBilling(input.billing, auth.origin),
    createAccountProfileReader(input.microsoftClientId),
    `${auth.origin}/v1/billing/return`,
  );
  return {
    billing,
    rules: paymentRules,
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
