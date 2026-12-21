import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { exportDiagnostics } from "./diagnostics";

test("local export includes versions, install sources and sanitized diagnostics across rotations", () => {
  const home = mkdtempSync(join(tmpdir(), "diagnostics-"));
  try {
    const out = join(home, "report.zip");
    const path = join(home, "logs.jsonl");
    const extension = join(home, "extensions", "example");
    mkdirSync(extension, { recursive: true });
    writeFileSync(
      join(extension, "package.json"),
      JSON.stringify({ name: "example", publisher: "test", version: "1.2.3", description: "private" }),
    );
    writeFileSync(
      join(home, "logs.1.jsonl"),
      `${JSON.stringify({
        event: "cli.command.failed",
        prompt: "private",
        err: { message: "secret=private", cause: { code: "23505", message: "private" } },
      })}\n`,
    );
    writeFileSync(
      path,
      `${JSON.stringify({
        event: "api.request.error",
        metadata: { text: "private" },
        password: "private",
        path: "/projects/private",
      })}\n`,
    );
    writeFileSync(join(home, "desktop-runtime.log"), "startup token=private\n");
    exportDiagnostics(out, home, path);
    const files = unzipSync(readFileSync(out));
    const logs = strFromU8(files["logs.jsonl"]!);
    expect(logs).toContain("23505");
    expect(logs).toContain("api.request.error");
    expect(strFromU8(files["desktop-runtime.log"]!)).not.toContain("private");
    const manifest = JSON.parse(strFromU8(files["diagnostics.json"]!));
    expect(manifest.extensions).toContainEqual({ id: "test.example", version: "1.2.3", source: "installed" });
    expect(manifest.databaseSchemaVersion).toBeTruthy();
    expect(
      Object.values(files)
        .map((bytes) => strFromU8(bytes))
        .join(""),
    ).not.toContain("private");
    expect(() => exportDiagnostics(out, home, path)).toThrow();
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("offline diagnostics use the home's database and matching extension API without opening it", () => {
  const home = mkdtempSync(join(tmpdir(), "diagnostics-database-"));
  const report = (name: string) => {
    const out = join(home, name);
    exportDiagnostics(out, home, join(home, "logs.jsonl"));
    return JSON.parse(strFromU8(unzipSync(readFileSync(out))["diagnostics.json"]!));
  };
  try {
    mkdirSync(join(home, "pstdio.db"));
    const legacy = report("legacy.zip");
    expect(legacy).toMatchObject({ databaseEngine: "pglite", apiVersion: "0.6.8" });
    rmSync(join(home, "pstdio.db"), { recursive: true });
    mkdirSync(join(home, ".pstdio-sqlite-home-v1"));
    const sqlite = report("sqlite.zip");
    expect(sqlite).toMatchObject({ databaseEngine: "sqlite", apiVersion: "0.7.0" });
    expect(sqlite.databaseSchemaVersion).toBeTruthy();
    expect(sqlite.databaseSchemaVersion).not.toBe(legacy.databaseSchemaVersion);
    expect(existsSync(join(home, "app.db"))).toBe(false);
    mkdirSync(join(home, "pstdio.db"));
    expect(report("mixed.zip")).toMatchObject({
      databaseEngine: "mixed",
      apiVersion: null,
      databaseSchemaVersion: null,
    });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
