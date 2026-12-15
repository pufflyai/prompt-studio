import { existsSync } from "node:fs";
import { readLogTail, resolveDefaultLogPath } from "pstdio-logging";
import type { Arguments, Argv } from "yargs";

export const command = "logs";
export const describe = "Show pstdio runtime logs";

export const builder = (yargs: Argv) =>
  yargs
    .option("lines", {
      alias: "n",
      default: 100,
      describe: "Number of log lines to show",
      type: "number",
    })
    .option("path", {
      describe: "Print the resolved log file path",
      type: "boolean",
    });

type Args = {
  lines?: number;
  path?: boolean;
};

type Deps = {
  exists: (path: string) => boolean;
  log: (message: string) => void;
  resolveLogPath: () => string;
};

const defaultDeps: Deps = {
  exists: existsSync,
  log: console.log,
  resolveLogPath: resolveDefaultLogPath,
};

export const createHandler =
  (deps: Partial<Deps> = {}) =>
  async (argv: Arguments<Args>) => {
    const resolvedDeps = { ...defaultDeps, ...deps };
    const logPath = resolvedDeps.resolveLogPath();

    if (argv.path) {
      resolvedDeps.log(logPath);
      return;
    }

    if (!resolvedDeps.exists(logPath)) {
      throw new Error(`No pstdio logs found at ${logPath}`);
    }

    resolvedDeps.log(readLogTail(logPath, argv.lines ?? 100));
  };

export const handler = createHandler();
