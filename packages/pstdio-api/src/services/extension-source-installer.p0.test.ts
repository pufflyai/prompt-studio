import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import {
  installExtensionSource,
  RepoScopedExtensionNeedsProjectFolderError,
} from "../features/extensions/install-extension-source";
import { parseLinkedFolderRef } from "../features/extensions/linked-folder-source";
import { InvalidExtensionFolderError } from "../features/extensions/local-extension-folder";
import { expectRejection } from "../test-utils/expect-rejection";
import { createExtensionSourceInstaller } from "./extension-source-installer";

let root: string;
let previousHome: string | undefined;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "host-source-install-"));
  previousHome = process.env.PSTDIO_HOME;
  process.env.PSTDIO_HOME = join(root, "home");
});
afterEach(() => {
  if (previousHome === undefined) delete process.env.PSTDIO_HOME;
  else process.env.PSTDIO_HOME = previousHome;
  rmSync(root, { recursive: true, force: true });
});
const manifest = (scope = "user", version = "1.0.0") =>
  JSON.stringify({
    name: "tool",
    publisher: "test",
    version,
    main: "./extension.ts",
    pstdio: { scope },
    engines: { pstdio: `^${legacyExtensionApi.apiVersion}` },
  });
const source = (path: string, scope = "user", version = "1.0.0") => {
  mkdirSync(path, { recursive: true });
  writeFileSync(join(path, "package.json"), manifest(scope, version));
  writeFileSync(join(path, "extension.ts"), "export default {};");
};
const installer = (workspace: { root_path: string | null; execution_kind: string }) =>
  createExtensionSourceInstaller({
    deps: {
      workspaceService: { getDefault: async () => workspace },
      release: { source: "registry", ref: "psx:https://base.prompt.studio/psx" },
    } as never,
    install: installExtensionSource,
  });
test("requires explicit GitHub origins for branch installs", async () => {
  const install = installer({ root_path: null, execution_kind: "remote" });
  await expectRejection(install("project", { source: { kind: "catalog", name: "pstdio.reports" } })).toThrow("retired");
  await expectRejection(install("project", { source: { kind: "catalog", name: "acme.notes", ref: "dev" } })).toThrow(
    "GitHub repository URL",
  );
});

test("does not treat a remote execution path as a host project folder", async () => {
  const install = installer({ root_path: join(root, "remote"), execution_kind: "remote" });
  const files = [new File([manifest("repo")], "package.json"), new File(["export default {};"], "extension.ts")];
  await expectRejection(
    install("project", {
      kind: "upload",
      folderName: "tool",
      files,
      force: false,
      skipInstall: true,
      development: false,
    }),
  ).toBeInstanceOf(RepoScopedExtensionNeedsProjectFolderError);
});

test("rejects project source symlinks that leave the owning workspace", async () => {
  const project = join(root, "project");
  const outside = join(root, "outside");
  mkdirSync(project);
  source(outside);
  symlinkSync(outside, join(project, "linked"), "junction");
  const install = installer({ root_path: project, execution_kind: "local" });
  await expectRejection(
    install("project", {
      source: { kind: "project-folder", path: "linked" },
      skipInstall: true,
    }),
  ).toThrow("leaves the host project");
});

test("installs a host folder as a copy or as a link that follows the folder, and refuses other folders", async () => {
  const shared = join(root, "OneDrive", "Extensions", "tool");
  source(shared);
  const install = installer({ root_path: null, execution_kind: "local" });

  const copy = await install("project", { source: { kind: "host-folder", path: shared }, skipInstall: true });
  const ref = (result: { source: { ref?: string } }) => parseLinkedFolderRef(result.source.ref);
  expect(ref(copy)).toBeNull();

  const linked = await install("project", {
    source: { kind: "host-folder", path: shared, link: true },
    force: true,
    skipInstall: true,
  });
  expect(ref(linked)?.path).toBe(realpathSync(shared));

  // A folder without package.json is a person's choice to correct, not a server failure.
  await expectRejection(
    install("project", {
      source: { kind: "host-folder", path: join(root, "OneDrive"), link: true },
      skipInstall: true,
    }),
  ).toBeInstanceOf(InvalidExtensionFolderError);
  await expectRejection(
    install("project", { source: { kind: "host-folder", path: "Extensions/tool" }, skipInstall: true }),
  ).toBeInstanceOf(InvalidExtensionFolderError);
});
