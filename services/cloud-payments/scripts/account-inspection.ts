import { addCloudRules, printAccountInspection } from "pst-account-manager/extension";
import { paymentRules } from "../src/payments";

// The same report as the manager's own command. It also counts Cloud that a subscription pays for.
addCloudRules(paymentRules);
await printAccountInspection();
