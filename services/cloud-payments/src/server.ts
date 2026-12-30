import { startManager } from "pst-account-manager/extension";
import { billingConfigFromEnvironment } from "./billing-stripe";
import { createPayments } from "./payments";

const billing = billingConfigFromEnvironment(process.env);
startManager((auth) =>
  createPayments(
    {
      billing,
      databaseUrl: process.env.DATABASE_URL ?? "",
      microsoftClientId: process.env.MICROSOFT_CLIENT_ID || undefined,
    },
    auth,
  ),
);
