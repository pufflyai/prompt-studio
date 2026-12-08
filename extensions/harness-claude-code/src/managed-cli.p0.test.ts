import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { resolveClaudeCommand, resolveManagedClaude } from "./cli";

for (const platform of ["darwin", "linux", "win32"] as const) {
  for (const arch of ["x64", "arm64"]) {
    test(`resolves the private native CLI for ${platform} ${arch}`, () => {
      const command = resolveManagedClaude({
        platform,
        arch,
        resolvePackage: (name) => join("/packages", name, "package.json"),
        exists: () => true,
      });
      expect(command).not.toBeNull();
      expect(command).toEndWith(platform === "win32" ? "claude.exe" : "claude");
    });
  }
}

test("reports a missing native dependency without invoking an installer", () => {
  expect(
    resolveManagedClaude({
      resolvePackage: () => {
        throw new Error("Not installed");
      },
    }),
  ).toBeNull();
});

test("finds the private Windows executable after an earlier lookup missed it", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "pstdio-claude-managed-")));
  try {
    const source = join(root, "extension", "src");
    const modules = join(root, "dependencies", "node_modules");
    const scope = join(modules, "@anthropic-ai");
    const wrapper = join(scope, "claude-code");
    const native = join(scope, "claude-code-win32-x64");
    const executable = join(native, "claude.exe");
    mkdirSync(source, { recursive: true });
    mkdirSync(wrapper, { recursive: true });
    writeFileSync(join(wrapper, "package.json"), "{}");
    symlinkSync(modules, join(root, "extension", "node_modules"), "junction");

    const entry = join(source, "cli.ts");
    copyFileSync(join(import.meta.dirname, "cli.ts"), entry);
    const { resolveManagedClaude: resolve } = (await import(pathToFileURL(entry).href)) as typeof import("./cli");
    const platform = { platform: "win32", arch: "x64" } as const;
    expect(resolve(platform)).toBeNull();

    mkdirSync(native);
    writeFileSync(join(native, "package.json"), "{}");
    writeFileSync(executable, "");
    expect(resolve(platform)).toBe(executable);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("prefers an existing CLI and otherwise uses the managed CLI", () => {
  expect(resolveClaudeCommand({ which: () => "/tools/cli", managed: () => "/private/cli" })).toBe("/tools/cli");
  expect(resolveClaudeCommand({ which: () => null, managed: () => "/private/cli" })).toBe("/private/cli");
});

test("uses a native executable for interactive sign-in through a Windows npm shim", () => {
  const native = "C:\\npm\\native.exe";
  expect(
    resolveClaudeCommand({
      platform: "win32",
      which: () => "C:\\npm\\cli.cmd",
      exists: () => false,
      managed: () => native,
    }),
  ).toBe(native);
});

test("native resolution outside Linux skips diagnostic reports", () => {
  const previous = process.report!.getReport;
  process.report!.getReport = () => {
    throw new Error("Report unavailable");
  };
  try {
    expect(
      resolveManagedClaude({ platform: "darwin", resolvePackage: () => "/private/package.json", exists: () => true }),
    ).not.toBeNull();
  } finally {
    process.report!.getReport = previous;
  }
});
