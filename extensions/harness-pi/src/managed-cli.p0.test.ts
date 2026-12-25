import { expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { piBunCommand, readManagedPiVersion, resolvePiCommand } from "./cli";

test("a private Pi script runs with bundled Bun and does not pass Bun mode to child tools", async () => {
  const root = mkdtempSync(join(tmpdir(), "pi-private-"));
  const entry = join(root, "cli.ts");
  writeFileSync(entry, 'console.log(JSON.stringify({version:"0.79.0",bunMode:process.env.BUN_BE_BUN??null}));');
  try {
    const resolved = resolvePiCommand({ which: () => null, managed: () => entry });
    const child = Bun.spawn([...resolved.command, "--version"], {
      env: { PATH: "/usr/bin:/bin", ...resolved.env },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(JSON.parse(await new Response(child.stdout).text())).toEqual({ version: "0.79.0", bunMode: null });
    expect(await child.exited).toBe(0);
    expect(resolvePiCommand({ which: () => "/global/pi", managed: () => entry }).command).toEqual(["/global/pi"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Windows Pi npm shims use their existing script with Bun", () => {
  const entry = "C:\\tools\\node_modules\\@earendil-works\\pi-coding-agent\\dist\\cli.js";
  expect(
    resolvePiCommand({
      which: () => "C:\\tools\\pi.cmd",
      platform: "win32",
      exists: (path) => path === entry,
      managed: () => "private",
    }).command.at(-1),
  ).toBe(entry);
});

test("a compiled host starts the bundled Pi when there is no Pi on PATH", async () => {
  const root = mkdtempSync(join(tmpdir(), "pi-compiled-"));
  try {
    mkdirSync(join(root, "src"));
    for (const file of ["cli.ts", "managed-preload.ts"]) {
      copyFileSync(new URL(file, import.meta.url), join(root, "src", file));
    }

    const packageRoot = join(root, "node_modules/@earendil-works/pi-coding-agent");
    mkdirSync(join(packageRoot, "dist/bundle"), { recursive: true });
    writeFileSync(
      join(packageRoot, "package.json"),
      JSON.stringify({
        name: "@earendil-works/pi-coding-agent",
        version: "1.11.0",
        bin: { pi: "dist/bundle/cli.js" },
        exports: { ".": { import: "./dist/index.js" } },
      }),
    );
    writeFileSync(join(packageRoot, "dist/index.js"), "export {};");
    writeFileSync(join(packageRoot, "dist/bundle/cli.js"), 'console.log("1.11.0");');

    const launcher = join(root, "launcher.ts");
    const probe = join(root, "probe.ts");
    const executable = join(root, process.platform === "win32" ? "compiled.exe" : "compiled");
    writeFileSync(launcher, "await import(process.argv[2]!);");
    writeFileSync(
      probe,
      `
      import { readManagedPiVersion, resolvePiCommand } from "./src/cli.ts";
      const { command, env } = resolvePiCommand({ which: () => null });
      const child = Bun.spawnSync(command, { env: { ...process.env, ...env } });
      if (child.exitCode !== 0) throw new Error(child.stderr.toString());
      console.log(JSON.stringify({ version: readManagedPiVersion(command, env), output: child.stdout.toString().trim() }));
      `,
    );

    const build = Bun.spawnSync([process.execPath, "build", "--compile", launcher, "--outfile", executable]);
    expect(build.exitCode, build.stderr.toString()).toBe(0);
    const run = Bun.spawnSync([executable, probe]);
    expect(run.exitCode, run.stderr.toString()).toBe(0);
    expect(JSON.parse(run.stdout.toString())).toEqual({ version: "1.11.0", output: "1.11.0" });
  } finally {
    // Windows can briefly retain the compiled executable after both children exit (ADR 0039).
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}, 15_000);

const managedBundle = () => {
  const root = mkdtempSync(join(tmpdir(), "pi-metadata-"));
  const entry = join(root, "dist/cli.js");
  mkdirSync(join(root, "dist"));
  writeFileSync(entry, 'console.log("0.79.0");');
  const writeManifest = (overrides: Record<string, unknown> = {}) =>
    writeFileSync(
      join(root, "package.json"),
      JSON.stringify({
        name: "@earendil-works/pi-coding-agent",
        version: "0.79.0",
        bin: { pi: "dist/cli.js" },
        ...overrides,
      }),
    );
  writeManifest();
  return { root, entry, ...piBunCommand(entry), writeManifest };
};

test("managed metadata is reread after a version change and rejects a removed CLI", () => {
  const bundle = managedBundle();
  try {
    expect(readManagedPiVersion(bundle.command, bundle.env, bundle.entry)).toBe("0.79.0");
    bundle.writeManifest({ version: "0.78.1" });
    expect(readManagedPiVersion(bundle.command, bundle.env, bundle.entry)).toBe("0.78.1");
    unlinkSync(bundle.entry);
    expect(readManagedPiVersion(bundle.command, bundle.env, bundle.entry)).toBeUndefined();
  } finally {
    rmSync(bundle.root, { recursive: true, force: true });
  }
});

test("managed metadata never substitutes for a different command or package override", () => {
  const bundle = managedBundle();
  try {
    expect(readManagedPiVersion(["external-pi"], bundle.env, bundle.entry)).toBeUndefined();
    expect(
      readManagedPiVersion([...bundle.command, "--session-dir", "elsewhere"], bundle.env, bundle.entry),
    ).toBeUndefined();
    expect(
      readManagedPiVersion(bundle.command, { ...bundle.env, PI_PACKAGE_DIR: bundle.root }, bundle.entry),
    ).toBeUndefined();
    expect(readManagedPiVersion(bundle.command, { ...bundle.env, BUN_BE_BUN: "" }, bundle.entry)).toBeUndefined();
  } finally {
    rmSync(bundle.root, { recursive: true, force: true });
  }
});

test("managed metadata requires the declared package and CLI to agree", () => {
  const bundle = managedBundle();
  try {
    bundle.writeManifest({ name: "another-agent" });
    expect(readManagedPiVersion(bundle.command, bundle.env, bundle.entry)).toBeUndefined();
    const other = join(bundle.root, "dist/other.js");
    writeFileSync(other, 'console.log("0.79.0");');
    bundle.writeManifest({ bin: { pi: "dist/other.js" } });
    expect(readManagedPiVersion(bundle.command, bundle.env, bundle.entry)).toBeUndefined();
    bundle.writeManifest({ version: "not a version" });
    expect(readManagedPiVersion(bundle.command, bundle.env, bundle.entry)).toBeUndefined();
    writeFileSync(join(bundle.root, "package.json"), "{");
    expect(readManagedPiVersion(bundle.command, bundle.env, bundle.entry)).toBeUndefined();
  } finally {
    rmSync(bundle.root, { recursive: true, force: true });
  }
});

test("managed metadata rejects a closer manifest that can change the CLI version", () => {
  const bundle = managedBundle();
  try {
    writeFileSync(join(bundle.root, "dist/package.json"), JSON.stringify({ name: "pi-binary", version: "0.78.1" }));
    expect(readManagedPiVersion(bundle.command, bundle.env, bundle.entry)).toBeUndefined();
  } finally {
    rmSync(bundle.root, { recursive: true, force: true });
  }
});
