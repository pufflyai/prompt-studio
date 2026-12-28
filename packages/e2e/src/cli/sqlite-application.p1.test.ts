import { expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { apiRequest, sqliteEnv, verifySqliteApplication } from "../helpers/sqlite-application";
import { stopChildProcess } from "../scripts/child-process";
import { PSTDIO_CLI } from "./helpers";
import { getFreePort, waitForReady } from "./start-api";
import { TEST_TIMEOUT } from "./timeouts";

const root = resolve(import.meta.dirname, "../../../..");
test(
  "serve persists installed extension commands and their edits across a SQLite process restart",
  () =>
    verifySqliteApplication(async (home, run) => {
      const port = await getFreePort();
      const origin = `http://127.0.0.1:${port}`;
      const child = spawn(
        process.execPath,
        ["--no-env-file", PSTDIO_CLI, "serve", "--foreground", "--port", String(port)],
        {
          cwd: root,
          env: {
            PATH: process.env.PATH,
            HOME: home,
            TMPDIR: home,
            PSTDIO_HOME: home,
            ...sqliteEnv,
            PSTDIO_DISABLE_EMBED_MANIFEST: "1",
            PSTDIO_EXTENSION_SOURCE_ROOT: root,
            PSTDIO_EXTENSION_RELEASE_REF: "main",
          },
          stdio: ["ignore", "ignore", "pipe"],
        },
      );
      child.stderr?.resume();
      try {
        await waitForReady(origin, child);
        await run(apiRequest(origin));
      } finally {
        await stopChildProcess(child);
      }
      expect(child.exitCode).toBe(0);
    }),
  TEST_TIMEOUT,
);
