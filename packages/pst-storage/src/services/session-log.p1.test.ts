import { expect, test } from "bun:test";
import {
  linkSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  truncateSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { projectStorageRoot } from "../storage/paths";
import { createSessionLogStorage } from "./session-log";

const fixture = () => {
  const root = mkdtempSync(join(tmpdir(), "event-log-"));
  const logs = createSessionLogStorage(root);
  const directory = join(projectStorageRoot(root, "p"), "session-events");
  return {
    root,
    logs,
    path: () => join(directory, readdirSync(directory)[0]!),
    close: () => rmSync(root, { recursive: true, force: true }),
  };
};
test("read only the committed event range and reject damaged or missing session log bytes", () => {
  const f = fixture();
  try {
    const first = f.logs.append("p", "../id", 0, JSON.stringify({ summary: "é".repeat(650000) }));
    const next = f.logs.append("p", "../id", first.end, '{"status":"stopped"}');
    expect(f.logs.read("p", "../id", next)).toBe('{"status":"stopped"}\n');
    expect(() => f.logs.read("p", "../id", { ...next, hash: first.hash })).toThrow("integrity");
    truncateSync(f.path(), first.end);
    expect(() => f.logs.read("p", "../id", next)).toThrow("Truncated");
    expect(() => f.logs.append("p", "../id", next.end, "{}")).toThrow("Truncated");
  } finally {
    f.close();
  }
});
test("a session file alias never permits reads or a rollback truncate of another file", () => {
  const f = fixture();
  try {
    const entry = f.logs.append("p", "s", 0, "{}");
    const path = f.path();
    const external = join(f.root, "other");
    writeFileSync(external, "keep");
    unlinkSync(path);
    linkSync(external, path);
    expect(() => f.logs.append("p", "s", 0, "{}")).toThrow();
    expect(() => f.logs.read("p", "s", entry)).toThrow();
    if (process.platform !== "win32") {
      unlinkSync(path);
      symlinkSync(external, path);
      expect(() => f.logs.append("p", "s", 0, "{}")).toThrow();
      expect(() => f.logs.read("p", "s", entry)).toThrow();
      expect(() => f.logs.remove("p", "s")).toThrow();
    }
    expect(readFileSync(external, "utf8")).toBe("keep");
  } finally {
    f.close();
  }
});
