import { apiLogger } from "./lib/logger";
import { logStartupPhase } from "./lib/startup-phase";
export const waitForExtensionStartup = (branches: Promise<unknown>[]) =>
  Promise.allSettled(branches)
    .then((results) => {
      const failures = results.filter((result) => result.status === "rejected");
      for (const { reason } of failures)
        apiLogger.error({ err: reason, event: "extensions.startup.error" }, "Extension startup failed");
      if (!failures.length) logStartupPhase("extensions_ready");
    })
    .catch((err) => apiLogger.error({ err, event: "extensions.startup.error" }, "Extension startup failed"));
