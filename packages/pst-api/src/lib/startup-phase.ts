import type { DbOpenPhase, SwitchPhase } from "pst-db";
import { startupLogger } from "./logger";

export type StartupPhase =
  | DbOpenPhase
  | "database_sqlite_backup"
  | "database_sqlite_copy"
  | "database_sqlite_install"
  | "extensions_ready"
  | "app_ready";

// Time since process start puts every step of one startup on the same clock, including Bun's own launch.
export const logStartupPhase = (phase: StartupPhase) => {
  const progress = { event: "runtime.startup.phase", phase, elapsedMs: Math.round(performance.now()) };
  // Desktop progress continues to consume the launch protocol even when file logging is enabled.
  if (process.env.PSTDIO_DESKTOP_SIDECAR === "1") process.stdout.write(`${JSON.stringify(progress)}\n`);
  startupLogger.info(progress, "Runtime startup progress");
};

// The desktop needs the current step, never a project, owner, path or record ID.
export const logSqliteSwitchPhase = (phase: SwitchPhase) => {
  if (phase === "copying") logStartupPhase("database_sqlite_copy");
  if (phase === "verified" || phase === "resuming") logStartupPhase("database_sqlite_install");
};
