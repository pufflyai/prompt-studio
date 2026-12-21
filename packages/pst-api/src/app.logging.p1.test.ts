import { expect } from "bun:test";
import { join } from "node:path";
import { readLogEntries } from "./test-utils/read-log-entries";
import { testProjectHome } from "./test-utils/test-project-home";

testProjectHome("request lifecycle emits structured log entries", async ({ open, root }) => {
  const originalLogPath = process.env.PSTDIO_LOG_PATH;
  const originalLogLevel = process.env.PSTDIO_LOG_LEVEL;
  const logPath = join(root, "logs.jsonl");
  process.env.PSTDIO_LOG_PATH = logPath;
  process.env.PSTDIO_LOG_LEVEL = "info";
  try {
    const { app, close } = await open();
    try {
      const response = await app.request("/healthz");
      expect(response.status).toBe(200);

      const isCompleted = (entry: Record<string, unknown>) =>
        entry.event === "api.request.completed" && entry.path === "/healthz" && entry.status === 200;
      const entries = await readLogEntries(logPath);
      const completed = entries.find(isCompleted);
      expect(completed).toBeDefined();
      expect(completed?.component).toBe("api");
      expect(typeof completed?.duration_ms).toBe("number");
    } finally {
      await close();
    }
  } finally {
    if (originalLogPath === undefined) delete process.env.PSTDIO_LOG_PATH;
    else process.env.PSTDIO_LOG_PATH = originalLogPath;
    if (originalLogLevel === undefined) delete process.env.PSTDIO_LOG_LEVEL;
    else process.env.PSTDIO_LOG_LEVEL = originalLogLevel;
  }
});
