import { expect, spyOn, test } from "bun:test";
import { join } from "node:path";
import { readLogEntries } from "./test-utils/read-log-entries";
import { testProjectHome } from "./test-utils/test-project-home";

testProjectHome("startup logs the selected engine phases at the default level", async ({ open, mode, root }) => {
  const previous = process.env.PSTDIO_LOG_PATH;
  const logPath = join(root, "startup.jsonl");
  process.env.PSTDIO_LOG_PATH = logPath;
  try {
    const app = await open();
    // Readiness excludes background discovery; let that phase finish before requesting shutdown.
    try {
      await app.extensionsReady;
    } finally {
      await app.close();
    }
  } finally {
    if (previous === undefined) delete process.env.PSTDIO_LOG_PATH;
    else process.env.PSTDIO_LOG_PATH = previous;
  }
  const rows = await readLogEntries(logPath);
  const phases = rows.filter((entry) => entry.event === "runtime.startup.phase");
  const expected =
    mode.storage === "records"
      ? ["database_migrated"]
      : [
          "database_locked",
          "database_engine_loaded",
          "database_image_restored",
          "database_opened",
          "database_index_nodes",
          "database_migrated",
        ];
  expect(phases.slice(0, expected.length).map((entry) => entry.phase)).toEqual(expected);
  expect(
    phases
      .slice(expected.length)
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
    const entries = await readLogEntries(process.env.PSTDIO_LOG_PATH);
    expect(entries).toContainEqual(
      expect.objectContaining({ msg: "Runtime startup progress", phase: "extensions_ready" }),
    );
  } finally {
    output.mockRestore();
    if (previous === undefined) delete process.env.PSTDIO_DESKTOP_SIDECAR;
    else process.env.PSTDIO_DESKTOP_SIDECAR = previous;
    if (path === undefined) delete process.env.PSTDIO_LOG_PATH;
    else process.env.PSTDIO_LOG_PATH = path;
  }
});
