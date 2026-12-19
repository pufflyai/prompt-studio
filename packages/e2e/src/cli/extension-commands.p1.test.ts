import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { copyFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { cleanupDirs, createGitRepo, createTempDir, runPstdio } from "./helpers";
import { type ApiInstance, startApi } from "./start-api";
import { SETUP_TIMEOUT, TEST_TIMEOUT } from "./timeouts";

let api: ApiInstance;
let cliHome = "";
const dirs: string[] = [];

beforeAll(async () => {
  api = await startApi({ env: { PSTDIO_DEFAULT_EXTENSIONS: "[]" } });
}, SETUP_TIMEOUT);

afterAll(async () => {
  await api?.stop();
});

beforeEach(() => {
  cliHome = createTempDir();
  dirs.push(cliHome);
});

afterEach(() => {
  cleanupDirs(dirs);
});

const run = (args: string, cwd: string) =>
  runPstdio(args, cwd, { PSTDIO_API_URL: api.url, PSTDIO_DEFAULT_EXTENSIONS: "[]", PSTDIO_HOME: cliHome });

describe("pstdio extension commands", () => {
  test(
    "routes namespace commands through API-owned command execution",
    () => {
      const repo = createGitRepo();
      dirs.push(repo);

      run("projects create extension-command-project", repo);
      const source = createTempDir();
      dirs.push(source);
      writeFileSync(
        join(source, "package.json"),
        JSON.stringify({
          name: "workbench-fixture",
          publisher: "pstdio",
          version: "1.0.0",
          type: "module",
          main: "./extension.ts",
          engines: { pstdio: `^${legacyExtensionApi.apiVersion}` },
        }),
      );
      copyFileSync(join(import.meta.dirname, "extension-commands.fixture.ts"), join(source, "real.ts"));
      symlinkSync("real.ts", join(source, "extension.ts"));
      run(`extensions add ${source} --skip-install`, repo);

      const rootHelp = run("--help", repo);
      expect(rootHelp).toContain("pstdio pstdio.workbench-fixture");

      const namespaceHelp = run("pstdio.workbench-fixture --help", repo);
      // Namespace help mirrors the yargs command-group layout: scriptName-prefixed
      // paths under a Commands section, plus an Options section.
      expect(namespaceHelp).toContain("Commands:");
      expect(namespaceHelp).toContain("pstdio pstdio.workbench-fixture counter bump");
      expect(namespaceHelp).toContain("Options:");

      const commandHelp = run("pstdio.workbench-fixture counter bump --help", repo);
      expect(commandHelp).toContain("--amount");

      const bump = JSON.parse(run("pstdio.workbench-fixture counter bump --amount 2", repo));
      expect(bump.counter).toBe(2);

      // The name-only namespace stays a deprecated alias for the same command.
      const read = JSON.parse(run("workbench-fixture counter read", repo));
      expect(read.counter).toBe(2);
    },
    TEST_TIMEOUT,
  );
});
