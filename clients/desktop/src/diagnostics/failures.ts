import "./reopen-profile";
import { app } from "electron";
import type { createLogger } from "pstdio-logging";

export const observeDesktopFailures = (logger: ReturnType<typeof createLogger>) => {
  // Monitor fatal exceptions without replacing Electron's existing shutdown behavior.
  process.on("uncaughtExceptionMonitor", (err, origin) =>
    logger.error({ event: "desktop.uncaught", origin, err }, "Uncaught desktop error"),
  );
  process.on("unhandledRejection", (err) =>
    logger.error({ event: "desktop.unhandledRejection", err }, "Unhandled desktop rejection"),
  );
  app.on("render-process-gone", (_event, _contents, details) => {
    if (details.reason === "clean-exit") return;
    logger.error(
      { event: "desktop.renderer.gone", exitCode: details.exitCode, err: new Error(details.reason) },
      "Desktop renderer exited",
    );
  });
};
