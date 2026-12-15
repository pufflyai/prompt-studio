import { expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLogger, readLogTail } from "./index";

test("upgrading a large log keeps complete recent records under the five-file limit", () => {
  const dir = mkdtempSync(join(tmpdir(), "log-retention-"));
  try {
    const logPath = join(dir, "logs.jsonl");
    const row = `${JSON.stringify({ message: "a".repeat(99980) })}\n`;
    writeFileSync(logPath, `${row.repeat(520)}{"message":"before"}\n`);
    const log = createLogger({ service: "test", logPath, sync: true });
    log.error({
      event: "after",
      err: new Error("token=ps647-SENSITIVE-MARKER", {
        cause: Object.assign(new Error("token=ps647-SENSITIVE-MARKER"), { code: "23505" }),
      }),
    });
    const files = readdirSync(dir).filter((name) => name.endsWith(".jsonl"));
    expect(files.sort()).toEqual(["logs.1.jsonl", "logs.2.jsonl", "logs.3.jsonl", "logs.4.jsonl", "logs.jsonl"]);
    for (const name of files) {
      const path = join(dir, name);
      expect(statSync(path).size).toBeLessThanOrEqual(10_000_000);
      expect(JSON.parse(readFileSync(path, "utf8").split("\n")[0]!)).toBeDefined();
    }
    const tail = readLogTail(logPath, 2);
    expect(tail).not.toContain("ps647-SENSITIVE-MARKER");
    const [before, after] = tail.split("\n").map((line) => JSON.parse(line));
    expect(before.message).toBe("before");
    expect(after.err.cause.code).toBe("23505");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
