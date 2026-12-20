import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createLogger, redactSensitiveText, resolveDefaultLogPath } from "./index";

const readJsonLines = (filePath: string) =>
  readFileSync(filePath, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>);

describe("resolveDefaultLogPath", () => {
  test("uses the configured db path directory when available", () => {
    const path = resolveDefaultLogPath({
      env: { PSTDIO_DB_PATH: "~/state/pstdio.db" },
      homedirPath: resolve("/home/tester"),
    });

    expect(path).toBe(resolve("/home/tester/state/logs.jsonl"));
  });

  test("allows explicit log path override", () => {
    const path = resolveDefaultLogPath({
      logPath: "~/custom/output.jsonl",
      homedirPath: resolve("/home/tester"),
    });

    expect(path).toBe(resolve("/home/tester/custom/output.jsonl"));
  });

  test("uses PSTDIO_HOME when no narrower state path is configured", () => {
    const path = resolveDefaultLogPath({
      env: { PSTDIO_HOME: "~/pstdio-dev" },
      homedirPath: resolve("/home/tester"),
    });

    expect(path).toBe(resolve("/home/tester/pstdio-dev/logs.jsonl"));
  });
});

describe("createLogger", () => {
  test("forwards enabled debug and child trace entries to stdout and the file", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "pstdio-logging-level-test-"));
    const logPath = join(tempRoot, "logs.jsonl");
    const writes: string[] = [];
    const originalWrite = process.stdout.write;
    try {
      (process.stdout as { write: typeof process.stdout.write }).write = ((chunk: string | Uint8Array) => {
        writes.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
        return true;
      }) as typeof process.stdout.write;
      const logger = createLogger({ level: "debug", logPath, service: "pstdio-test", sync: true, env: {} });
      logger.trace({ event: "filtered" });
      logger.debug({ event: "debug" });
      logger.child({}, { level: "trace" }).trace({ event: "child-trace" });
      expect(readJsonLines(logPath).map((entry) => entry.event)).toEqual(["debug", "child-trace"]);
      expect(writes.flatMap((line) => line.trim().split("\n")).map((line) => JSON.parse(line).event)).toEqual([
        "debug",
        "child-trace",
      ]);
    } finally {
      process.stdout.write = originalWrite;
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  const originalLogPath = process.env.PSTDIO_LOG_PATH;
  const originalLogTargets = process.env.PSTDIO_LOG_TARGETS;
  const originalLogLevel = process.env.PSTDIO_LOG_LEVEL;

  afterEach(() => {
    if (originalLogPath === undefined) {
      delete process.env.PSTDIO_LOG_PATH;
    } else {
      process.env.PSTDIO_LOG_PATH = originalLogPath;
    }

    if (originalLogTargets === undefined) {
      delete process.env.PSTDIO_LOG_TARGETS;
    } else {
      process.env.PSTDIO_LOG_TARGETS = originalLogTargets;
    }

    if (originalLogLevel === undefined) {
      delete process.env.PSTDIO_LOG_LEVEL;
    } else {
      process.env.PSTDIO_LOG_LEVEL = originalLogLevel;
    }
  });

  test("defaults to error level", async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "pstdio-logging-level-default-test-"));
    const logPath = join(tempRoot, "logs.jsonl");

    try {
      process.env.PSTDIO_LOG_PATH = logPath;

      const logger = createLogger({ service: "pstdio-test", sync: true });
      logger.info({ event: "test.info-default" }, "info should be suppressed");
      logger.error({ event: "test.error-default" }, "error should be emitted");

      const entries = readJsonLines(logPath);
      expect(entries).toHaveLength(1);
      expect(entries[0]?.event).toBe("test.error-default");
      expect(entries[0]?.level).toBe(50);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  test("writes newline-delimited JSON entries to file target", async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "pstdio-logging-test-"));
    const logPath = join(tempRoot, "logs.jsonl");

    try {
      process.env.PSTDIO_LOG_PATH = logPath;

      const logger = createLogger({ level: "info", service: "pstdio-test", sync: true });
      logger.info({ event: "test.event", component: "test" }, "hello");

      const entries = readJsonLines(logPath);
      expect(entries).toHaveLength(1);
      expect(entries[0]?.event).toBe("test.event");
      expect(entries[0]?.component).toBe("test");
      expect(entries[0]?.msg).toBe("hello");
      expect(entries[0]?.service).toBe("pstdio-test");
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  test.skipIf(process.platform === "win32")("keeps log files and new log folders private to the user", async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "pstdio-logging-test-"));
    const logPath = join(tempRoot, "state", "logs.jsonl");
    const existingPath = join(tempRoot, "existing.jsonl");
    writeFileSync(existingPath, "", { mode: 0o644 });

    try {
      process.env.PSTDIO_LOG_PATH = logPath;
      createLogger({ level: "info", service: "pstdio-test", sync: true }).info("new file");
      process.env.PSTDIO_LOG_PATH = existingPath;
      createLogger({ level: "info", service: "pstdio-test", sync: true }).info("existing file");

      expect(statSync(join(tempRoot, "state")).mode & 0o777).toBe(0o700);
      expect(statSync(logPath).mode & 0o777).toBe(0o600);
      expect(statSync(existingPath).mode & 0o777).toBe(0o600);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  test("writes to stdout by default while also writing to the file sink", async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "pstdio-logging-stdout-default-test-"));
    const logPath = join(tempRoot, "logs.jsonl");
    const writes: string[] = [];
    const originalWrite = process.stdout.write;

    try {
      process.env.PSTDIO_LOG_PATH = logPath;
      delete process.env.PSTDIO_LOG_TARGETS;

      // Capture writes to verify stdout is always included in the effective stream set.
      (process.stdout as { write: typeof process.stdout.write }).write = ((chunk: string | Uint8Array) => {
        writes.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
        return true;
      }) as typeof process.stdout.write;

      const logger = createLogger({ level: "info", service: "pstdio-test", sync: true });
      logger.info({ event: "test.stdout-default" }, "default stdout");

      const entries = readJsonLines(logPath);
      expect(entries).toHaveLength(1);
      expect(entries[0]?.event).toBe("test.stdout-default");
      expect(writes.some((line) => line.includes('"event":"test.stdout-default"'))).toBe(true);
    } finally {
      (process.stdout as { write: typeof process.stdout.write }).write = originalWrite;
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  test("redacts sensitive payload fields", async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "pstdio-logging-redact-test-"));
    const logPath = join(tempRoot, "logs.jsonl");

    try {
      process.env.PSTDIO_LOG_PATH = logPath;

      const logger = createLogger({ level: "info", service: "pstdio-test", sync: true });
      logger.info(
        {
          event: "test.secret",
          component: "test",
          authorization: "Bearer xyz",
          api_token: "abc",
        },
        "with secret fields",
      );

      const [entry] = readJsonLines(logPath);
      expect(entry?.authorization).toBe("[Redacted]");
      expect(entry?.api_token).toBe("[Redacted]");
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  test("configured env supplemental targets replace default file sink", async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "pstdio-logging-stdout-only-test-"));
    const logPath = join(tempRoot, "logs.jsonl");

    try {
      process.env.PSTDIO_LOG_PATH = logPath;
      process.env.PSTDIO_LOG_TARGETS = "stdout";

      const logger = createLogger({ level: "info", service: "pstdio-test", sync: true });
      logger.info({ event: "test.stdout-only" }, "stdout only");

      await Bun.sleep(10);
      expect(existsSync(logPath)).toBe(false);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  test("explicit targets override env supplemental targets", async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "pstdio-logging-explicit-targets-test-"));
    const logPath = join(tempRoot, "logs.jsonl");

    try {
      process.env.PSTDIO_LOG_PATH = logPath;
      process.env.PSTDIO_LOG_TARGETS = "stdout";

      const logger = createLogger({
        level: "info",
        service: "pstdio-test",
        sync: true,
        targets: [{ type: "file" }],
      });
      logger.info({ event: "test.explicit-targets" }, "explicit file sink");

      const entries = readJsonLines(logPath);
      expect(entries).toHaveLength(1);
      expect(entries[0]?.event).toBe("test.explicit-targets");
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});

describe("redactSensitiveText", () => {
  test("redacts an entire granted URL even when its query contains a labeled credential", () => {
    const url = "postgres://alice:fixture-password@db/app?token=abc";
    expect(redactSensitiveText(`failed ${url}`, [url])).toBe("failed [Redacted]");
  });

  test("bounds diagnostics and protects overlapping literals across the cutoff", () => {
    expect(redactSensitiveText("prefix-abcdefghi", ["abcde", "defghi"], 12)).toBe("prefix-[Reda");
    expect(redactSensitiveText("eeee", Array(12).fill("e"), 16)).toBe("[Redacted][Redac");
  });
  test.each([{}, { AUTH_MODE: "token" }])("protects labeled credentials with environment %j", (env) => {
    const output = redactSensitiveText("token=credential-fixture-4d9a72", Object.values(env));
    expect(output).toBe(env.AUTH_MODE ? "[Redacted]=[Redacted]" : "token=[Redacted]");
  });

  test("removes bearer, named, URL, command, and known runtime secrets", () => {
    const secret = "runtime-secret-value";
    const redacted = redactSensitiveText(
      `Authorization: Bearer bearer-value token=named-value http://localhost/?api_token=url-value --password command-value ${secret}`,
      [secret],
    );

    expect(redacted).not.toContain("bearer-value");
    expect(redacted).not.toContain("named-value");
    expect(redacted).not.toContain("url-value");
    expect(redacted).not.toContain("command-value");
    expect(redacted).not.toContain(secret);
    expect(redacted).toContain("[Redacted]");
  });
});

test("runtime credential assignments are redacted under either spelling", () => {
  expect(redactSensitiveText("PST_INVOCATION_TOKEN=private PSTDIO_API_TOKEN=legacy")).toBe(
    "PST_INVOCATION_TOKEN=[Redacted] PSTDIO_API_TOKEN=[Redacted]",
  );
});
