import { apiLogger } from "./lib/logger";
import { logStartupPhase } from "./lib/startup-phase";
export const waitForExtensionStartup = (branches: Promise<unknown>[]) =>
  Promise.allSettled(branches)
    .then((results) => {
      const failures = results.filter((result) => result.status === "rejected");
      if (failures.length)
        throw new AggregateError(
          failures.map((result) => result.reason),
          "Extension startup failed",
        );
      logStartupPhase("extensions_ready");
    })
    .catch((err) => apiLogger.error({ err, event: "extensions.startup.error" }, "Extension startup failed"));
