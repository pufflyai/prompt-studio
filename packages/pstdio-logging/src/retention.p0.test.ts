import { expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { acquireFileMutationLock } from "pstdio-paths";
import { createLogger, readLogTail } from "./index";
import { drainLogWrites, rotatingDestination } from "./retention";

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

for (const mode of ["sync", "async"]) {
  test(`Node delivers a contended ${mode} file write before exit and releases its claim`, async () => {
    const dir = mkdtempSync(join(tmpdir(), "log-exit-"));
    const path = join(dir, "logs.jsonl");
    const release = acquireFileMutationLock(path);
    try {
      const build = await Bun.build({
        entrypoints: [join(import.meta.dir, "log-exit.fixture.ts")],
        outdir: dir,
        target: "node",
        format: "cjs",
      });
      const child = Bun.spawn(["node", build.outputs[0]!.path, path, mode], { stderr: "inherit" });
      try {
        const waiting = () => readdirSync(`${path}.lock`).some((file) => file.endsWith(".waiting"));
        for (let i = 0; i < 400 && !waiting() && child.exitCode === null; i++) await Bun.sleep(5);
        expect(waiting()).toBe(true);
        release();
        expect(await child.exited).toBe(0);
        expect(readLogTail(path, 1)).toContain("cli.command.completed");
        expect(readdirSync(`${path}.lock`)).toEqual([]);
      } finally {
        if (child.exitCode === null) child.kill();
        await child.exited;
      }
    } finally {
      release();
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test("host writers preserve a burst in order while another writer owns the log", async () => {
  const dir = mkdtempSync(join(tmpdir(), "log-burst-"));
  const path = join(dir, "logs.jsonl");
  const release = acquireFileMutationLock(path);
  try {
    const writers = [rotatingDestination(path, false), rotatingDestination(path, false)];
    const lines = Array.from({ length: 800 }, (_, n) => `${JSON.stringify({ n })}\n`);
    for (const [index, line] of lines.entries()) writers[index % writers.length]!.write(line);
    setImmediate(release);
    await drainLogWrites();
    expect(readFileSync(path, "utf8")).toBe(lines.join(""));
    expect(readdirSync(`${path}.lock`)).toEqual([]);
  } finally {
    release();
    rmSync(dir, { recursive: true, force: true });
  }
});
