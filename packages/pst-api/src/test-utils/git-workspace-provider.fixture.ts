import { afterAll } from "bun:test";
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { legacyExtensionApi } from "pst-api-contracts/extension-host";
import type { EndpointApp } from "./test-with-app";

const workspaces = resolve(import.meta.dir, "../../../../extensions/pstdio-workspaces");
let legacySource: string | undefined;
afterAll(async () => {
  if (legacySource) await rm(legacySource, { recursive: true, force: true });
  legacySource = undefined;
});

// Once Workspaces uses Records for saved views, only its Git provider still
// speaks the old host API. Exercise the same provider without the new views.
const legacyProvider = async () => {
  if (legacySource) return legacySource;
  const root = await mkdtemp(join(tmpdir(), "legacy-git-provider-"));
  try {
    await cp(join(workspaces, "src/git"), join(root, "git"), {
      recursive: true,
      filter: (file) => !file.endsWith(".test.ts") && !file.endsWith(".test-fixture.ts"),
    });
    await symlink(join(workspaces, "node_modules"), join(root, "node_modules"), "junction");
    await writeFile(
      join(root, "package.json"),
      JSON.stringify({
        publisher: "pstdio",
        name: "workspaces",
        displayName: "Git provider fixture",
        version: "0.0.0",
        main: "./extension.ts",
        engines: { pstdio: `^${legacyExtensionApi.apiVersion}` },
        pstdio: { scope: "user" },
      }),
    );
    await writeFile(
      join(root, "extension.ts"),
      'import {gitWorkspace} from "./git/provider"; export default { workspaceTypes: [gitWorkspace] };',
    );
    legacySource = root;
    return root;
  } catch (error) {
    await rm(root, { recursive: true, force: true });
    throw error;
  }
};

export const enableGitWorkspaceProvider = async (handle: Pick<EndpointApp, "app" | "deps">, projectId: string) => {
  const mode = handle.deps.extensionApiMode;
  const installed = JSON.parse(await readFile(join(workspaces, "package.json"), "utf8"));
  const sourcePath =
    mode.storage === "legacy" && !Bun.semver.satisfies(mode.apiVersion, installed.engines.pstdio)
      ? await legacyProvider()
      : workspaces;
  const manifest =
    sourcePath === workspaces ? installed : JSON.parse(await readFile(join(sourcePath, "package.json"), "utf8"));
  const response = await handle.app.request(`/v1/projects/${projectId}/extensions/installed/workspaces/enable`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: "workspaces",
      displayName: "Git workspaces",
      extensionId: "pstdio.workspaces",
      manifest,
      sourcePath,
      sourceHash: null,
      sourceKind: "local_path",
      sourceRef: null,
      version: manifest.version,
    }),
  });
  if (response.status !== 200) throw new Error(`Cannot enable Git workspace fixture: ${await response.text()}`);
};
