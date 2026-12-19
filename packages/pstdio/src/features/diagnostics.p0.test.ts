import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
