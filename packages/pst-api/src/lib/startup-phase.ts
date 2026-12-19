import type { DbOpenPhase } from "pstdio-db";
import { startupLogger } from "./logger";

export type StartupPhase = DbOpenPhase | "extensions_ready" | "app_ready";

// Time since process start puts every step of one startup on the same clock, including Bun's own launch.
export const logStartupPhase = (phase: StartupPhase) => {
  const progress = { event: "runtime.startup.phase", phase, elapsedMs: Math.round(performance.now()) };
  // Desktop progress continues to consume the launch protocol even when file logging is enabled.
  if (process.env.PSTDIO_DESKTOP_SIDECAR === "1") process.stdout.write(`${JSON.stringify(progress)}\n`);
  startupLogger.info(progress, "Runtime startup progress");
};
