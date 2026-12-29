import { expect, spyOn, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seedClosedHome } from "pst-db-migration/tools";
import * as startup from "./lib/startup-phase";
import { openAppDatabase } from "./open-app-database";
import { createTestApp } from "./test-utils/create-test-app";

test("startup logs each step at the default level with the database worker", async () => {
  const logPath = process.env.PSTDIO_LOG_PATH as string;
  const previousLines = existsSync(logPath) ? readFileSync(logPath, "utf8").split("\n").filter(Boolean).length : 0;
  const app = await createTestApp();
  // Readiness excludes background discovery; let that phase finish before requesting shutdown.
  try {
    await app.extensionsReady;
  } finally {
    await app.close();
  }

  const phases = readFileSync(logPath, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .slice(previousLines)
    .map((line) => JSON.parse(line) as { event?: string; phase?: string; elapsedMs?: number })
    .filter((entry) => entry.event === "runtime.startup.phase");

  expect(phases.slice(0, 3).map((entry) => entry.phase)).toEqual([
    "database_locked",
    "database_opened",
    "database_migrated",
  ]);
  expect(
    phases
      .slice(3)
      .map((entry) => entry.phase)
      .sort(),
  ).toEqual(["app_ready", "extensions_ready"]);
  const elapsed = phases.map((entry) => entry.elapsedMs as number);
  expect(elapsed).toEqual([...elapsed].sort((left, right) => left - right));
});

test("the sidecar preserves the desktop progress protocol without duplicating structured output", async () => {
  const { logStartupPhase } = await import("./lib/startup-phase");
  const output = spyOn(process.stdout, "write").mockReturnValue(true);
  const previous = process.env.PSTDIO_DESKTOP_SIDECAR;
  const path = process.env.PSTDIO_LOG_PATH;
  try {
    process.env.PSTDIO_DESKTOP_SIDECAR = "1";
    process.env.PSTDIO_LOG_PATH = `${path}.sidecar`;
    logStartupPhase("extensions_ready");
    expect(output.mock.calls).toHaveLength(1);
    expect(JSON.parse(String(output.mock.calls[0]![0]))).toEqual({
      event: "runtime.startup.phase",
      phase: "extensions_ready",
      elapsedMs: expect.any(Number),
    });
    expect(readFileSync(process.env.PSTDIO_LOG_PATH, "utf8")).toContain("Runtime startup progress");
  } finally {
    output.mockRestore();
    if (previous === undefined) delete process.env.PSTDIO_DESKTOP_SIDECAR;
    else process.env.PSTDIO_DESKTOP_SIDECAR = previous;
    if (path === undefined) delete process.env.PSTDIO_LOG_PATH;
    else process.env.PSTDIO_LOG_PATH = path;
  }
});

test("desktop progress stays on migration until SQLite replaces the legacy directory", async () => {
  const root = mkdtempSync(join(tmpdir(), "startup-progress-"));
  const path = join(root, "pstdio.db");
  const events: [string, boolean][] = [];
  const log = spyOn(startup, "logStartupPhase").mockImplementation((phase) => {
    if (phase === "database_opened" || phase === "database_migrated") events.push([phase, statSync(path).isFile()]);
  });
  try {
    await seedClosedHome(path);
    const db = await openAppDatabase(path);
    await db.close();
    expect(events).toEqual([
      ["database_opened", false],
      ["database_migrated", true],
    ]);
  } finally {
    log.mockRestore();
    rmSync(root, { recursive: true, force: true });
  }
});
