import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TEST_TIMEOUT } from "../cli/timeouts";
import { buildBinary, PACKAGED_BINARY_PATH } from "./packaged-helpers";
import { PACKAGED_TEST_TIMEOUT } from "./packaged-test-timeout";

const REPO_ROOT = join(import.meta.dirname, "../../../..");
const PACKAGE_JSON = join(REPO_ROOT, "packages/pstdio/package.json");
const BIN_ENTRYPOINT = join(REPO_ROOT, "packages/pstdio/bin/pstdio.cjs");
const BUILD_TIMEOUT = 180_000;

let sandbox: string;
let entrypoint: string;

beforeAll(() => {
  buildBinary();

  // Stage the real npm entrypoint beside its platform package, as npm installs them.
  // Running the repository copy lets its optional dependencies shadow the fixture.
  // This simulates what npm installs when a user runs `npx pstdio`.
  sandbox = mkdtempSync(join(tmpdir(), "pstdio-npm-e2e-"));

  const binDir = join(sandbox, "node_modules", "pstdio", "bin");
  mkdirSync(binDir, { recursive: true });
  entrypoint = join(binDir, "pstdio.cjs");
  copyFileSync(BIN_ENTRYPOINT, entrypoint);
  copyFileSync(join(REPO_ROOT, "packages/pstdio/bin/resolve-package.cjs"), join(binDir, "resolve-package.cjs"));

  const resolvePackageName = require(join(REPO_ROOT, "packages/pstdio/bin/resolve-package.cjs")).resolvePackageName;
  const platformPkg = resolvePackageName(process.platform, process.arch);
  const pkgDir = join(sandbox, "node_modules", ...platformPkg.split("/"));

  mkdirSync(pkgDir, { recursive: true });
  writeFileSync(join(pkgDir, "package.json"), JSON.stringify({ name: platformPkg, main: "./index.cjs" }));
  writeFileSync(join(pkgDir, "index.cjs"), `module.exports = ${JSON.stringify(PACKAGED_BINARY_PATH)};\n`);
}, BUILD_TIMEOUT);

afterAll(() => {
  if (sandbox) rmSync(sandbox, { recursive: true, force: true });
});

describe("npm entrypoint (bin/pstdio.cjs via node)", () => {
  test("declares pst as an npm binary alias", () => {
    const packageJson = require(PACKAGE_JSON);
    expect(packageJson.bin.pst).toBe(packageJson.bin.pstdio);
  });

  test(
    "runs --version through the node entrypoint",
    async () => {
      // The wrapper relays its stdio to the native binary. Use files to avoid inherited Bun output pipes on Windows.
      const stdout = Bun.file(join(sandbox, "stdout"));
      const stderr = Bun.file(join(sandbox, "stderr"));
      const child = Bun.spawn(["node", entrypoint, "--version"], {
        cwd: sandbox,
        stdin: "ignore",
        stdout,
        stderr,
        timeout: TEST_TIMEOUT,
      });
      const exitCode = await child.exited;
      const output = await stdout.text();
      expect(
        exitCode,
        `Node entrypoint exited with ${child.signalCode ?? exitCode}\n${output}\n${await stderr.text()}`,
      ).toBe(0);
      expect(output.trim()).toMatch(/\d+\.\d+\.\d+/);
    },
    PACKAGED_TEST_TIMEOUT,
  );
});
