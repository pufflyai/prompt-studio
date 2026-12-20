import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PlaywrightTestConfig } from "@playwright/test";
import { PSTDIO_E2E_DEFAULT_EXTENSIONS } from "./default-extensions";
import { fixtureServerReady } from "./scripts/server-readiness";
import { uiOrigin } from "./ui-server";

const repoRoot = join(import.meta.dirname, "../../..");
const serverUrl = new URL(uiOrigin);

// Playwright evaluates the config again in every worker. Keeping the run id and home in the
// environment makes every process use the same output folder and server home.
export const e2eRunId = process.env.E2E_RUN_ID ?? `${Date.now()}-${process.pid}`;
const homePath = process.env.E2E_HOME ?? mkdtempSync(join(tmpdir(), "pstdio-e2e-home-"));
process.env.E2E_RUN_ID = e2eRunId;
process.env.E2E_HOME = homePath;

// Installer tarballs and the temporary registry live in the runner directory.
// SQLite must start with an empty app home and refuses unrelated entries.
const appHome = process.env.E2E_SQLITE === "1" ? join(homePath, "sqlite-home") : homePath;
const bunCacheDir = process.env.E2E_BUN_CACHE_DIR ?? join(tmpdir(), "pstdio-e2e-bun-cache", e2eRunId);

// The isolated `pst serve` runtime shared by the dashboard and performance suites.
export const serveWebServer = {
  command: `bun src/scripts/serve-ui.ts --host ${serverUrl.hostname} --port ${serverUrl.port}`,
  // Liveness deliberately precedes background extension setup. Functional tests need their
  // installed tools registered, inside this same server-start allowance, before creating projects.
  // Playwright races URL and stdout conditions, so use only the combined completion signal.
  wait: { stdout: fixtureServerReady },
  reuseExistingServer: false,
  // Cold tool installation alone took 26 s in release verification. This bounds fixture
  // preparation as well as serve startup; product startup budgets are measured separately.
  timeout: 120_000,
  env: {
    PSTDIO_DISABLE_EMBED_MANIFEST: "1",
    ...(process.env.E2E_SQLITE === "1"
      ? { PSTDIO_EXPERIMENTAL_SQLITE: "1", PSTDIO_DB_PATH: join(appHome, "pstdio.db") }
      : { PSTDIO_DB_PATH: ":memory:" }),
    PSTDIO_STORAGE_PATH: join(appHome, "storage"),
    PSTDIO_EVENT_BUS_BUFFER_SIZE: "5",
    PSTDIO_HOME: appHome,
    PSTDIO_LOG_PATH: join(repoRoot, "packages/e2e/test-results/ui-runtime", `${e2eRunId}.jsonl`),
    PSTDIO_DEFAULT_EXTENSIONS: PSTDIO_E2E_DEFAULT_EXTENSIONS,
    PSTDIO_EXTENSION_RELEASE_REF: "psx:https://base.prompt.studio/psx",
    PSTDIO_EXTENSION_SOURCE_ROOT: repoRoot,
    PSTDIO_TERMINAL_ORIGINS: uiOrigin,
    HOME: homePath,
    BUN_INSTALL_CACHE_DIR: bunCacheDir,
  },
} satisfies PlaywrightTestConfig["webServer"];
