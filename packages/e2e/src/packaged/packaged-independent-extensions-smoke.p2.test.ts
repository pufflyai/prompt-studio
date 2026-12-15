import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PackageAssetDescriptor } from "@pstdio/sdk/extensions";
import type { InstallExtensionResponse, InstallTarget } from "pstdio-api-contracts";
import { resolvePackageAssetPath } from "pstdio-extensions";
import { folderProjectInput } from "../helpers/folder-project";
import { runPackagedAsync } from "./packaged-helpers";
import { runtimeAuthorization, startPackagedServe, stopProcess } from "./packaged-serve-helpers";
import { writeRegistryNotes } from "./registry-notes.fixture";
import { startRegistryService } from "./registry-service.fixture";
import { startRegistryWireFixture } from "./registry-wire.fixture";

const closeFixtureRuntime = async (root: string, home: string) => {
  if (existsSync(join(home, "runtime.json"))) await runPackagedAsync(["close", "--force"], root, { PSTDIO_HOME: home });
};

test.each([
  "0.45.1",
  "0.46.0-nightly.20261028030226",
])("a packaged CLI preserves version %s and gives unchanged extension contents identical archives across time", async (version) => {
  const root = await mkdtemp(join(tmpdir(), "packaged-extension-reproducibility-"));
  const home = join(root, "home");
  try {
    const source = join(root, "notes");
    await mkdir(home);
    await writeRegistryNotes(source, version);
    const args = ["extensions", "pack", source, "--out-dir", root];
    const path = (await runPackagedAsync(args, root, { PSTDIO_HOME: home })).trim();
    expect(path).toBe(join(root, `pstdio.notes-${version}.tgz`));
    expect(existsSync(join(home, "runtime.json"))).toBe(false);
    const first = await Bun.file(path).bytes();
    const files = await new Bun.Archive(first).files();
    expect(JSON.parse(await files.get("package.json")!.text()).version).toBe(version);
    await Bun.sleep(1100);
    const repeated = (await runPackagedAsync(args, root, { PSTDIO_HOME: home })).trim();
    expect(await Bun.file(repeated).bytes()).toEqual(first);
  } finally {
    await closeFixtureRuntime(root, home);
    await rm(root, { recursive: true, force: true });
  }
});

test("a packaged host packs, installs and upgrades an independently published extension without changing host version", async () => {
  const root = await mkdtemp(join(tmpdir(), "packaged-independent-extensions-"));
  const home = join(root, "host");
  const registry =
    process.env.E2E_PSX_REAL_SERVICE === "1" ? await startRegistryService() : await startRegistryWireFixture();
  let host: Awaited<ReturnType<typeof startPackagedServe>> | undefined;
  let registryClosed = false;
  try {
    const source = join(root, "notes");
    const repo = join(root, "project");
    for (const dir of [home, repo]) await mkdir(dir);
    const publish = async (version: string) => {
      await writeRegistryNotes(source, version);
      const output = await runPackagedAsync(["extensions", "pack", source, "--out-dir", root], root, {
        PSTDIO_HOME: home,
      });
      const path = output.trim();
      expect(path).toBe(join(root, `pstdio.notes-${version}.tgz`));
      await registry.publish(path);
    };
    const before = await runPackagedAsync(["--version"], root, { PSTDIO_HOME: home });
    await publish("0.45.1");
    expect(existsSync(join(home, "runtime.json"))).toBe(false);
    host = await startPackagedServe(home, { PSTDIO_EXTENSION_RELEASE_REF: `psx:${registry.origin}` });
    const response = await fetch(`${host.baseUrl}/v1/projects`, {
      method: "POST",
      headers: { ...runtimeAuthorization(host.descriptor), "content-type": "application/json" },
      body: JSON.stringify(folderProjectInput({ name: "Independent Extensions" }, repo)),
    });
    expect(response.status).toBe(201);
    const project = (await response.json()) as { id: string };
    const env = { PSTDIO_HOME: home, PSTDIO_API_URL: host.baseUrl, PSTDIO_API_TOKEN: host.descriptor.token };
    await runPackagedAsync(["extensions", "add", "pstdio.notes"], repo, env);
    const reinstalled = await fetch(`${host.baseUrl}/v1/projects/${project.id}/extensions/install`, {
      method: "POST",
      headers: { ...runtimeAuthorization(host.descriptor), "content-type": "application/json" },
      body: JSON.stringify({ source: { kind: "catalog", name: "pstdio.notes" }, force: true }),
    });
    expect(reinstalled.status).toBe(201);
    const installed = (await reinstalled.json()) as InstallExtensionResponse;
    const templates = installed.source.manifest.templates as Array<{ source: PackageAssetDescriptor }>;
    expect(resolvePackageAssetPath(templates[0]!.source)).toBe(join(installed.source.targetPath, "note.md"));
    expect(await runPackagedAsync(["pstdio.notes", "version", "--project-id", project.id], repo, env)).toContain(
      "0.45.1",
    );
    await publish("0.45.2");
    expect(
      await runPackagedAsync(["extensions", "update", "pstdio-notes", "--project-id", project.id], repo, env),
    ).toContain("0.45.2");
    expect(await runPackagedAsync(["pstdio.notes", "version", "--project-id", project.id], repo, env)).toContain(
      "0.45.2",
    );
    expect(await runPackagedAsync(["--version"], root, { PSTDIO_HOME: home })).toBe(before);
    await registry.close();
    registryClosed = true;
    const target = await fetch(`${host.baseUrl}/v1/projects/${project.id}/extensions/install-target`, {
      method: "POST",
      headers: { ...runtimeAuthorization(host.descriptor), "content-type": "application/json" },
      body: JSON.stringify({ id: "pstdio.notes", scope: "user", installName: "pstdio-notes" }),
    });
    expect(target.status).toBe(200);
    const { existing } = (await target.json()) as InstallTarget;
    expect(existing?.id).toBe("pstdio.notes");
    await runPackagedAsync(
      [
        "extensions",
        "add",
        join(root, "pstdio.notes-0.45.1.tgz"),
        "--name",
        "pstdio-notes",
        "--force",
        "--expected-target",
        existing!.expectedTarget,
      ],
      repo,
      env,
    );
    expect(await runPackagedAsync(["pstdio.notes", "version", "--project-id", project.id], repo, env)).toContain(
      "0.45.1",
    );
    const manifestPath = join(source, "package.json");
    const manifest = JSON.parse(await Bun.file(manifestPath).text());
    await Bun.write(manifestPath, JSON.stringify({ ...manifest, publisher: "con" }));
    const portablePackage = (
      await runPackagedAsync(["extensions", "pack", source, "--out-dir", root], root, env)
    ).trim();
    expect(portablePackage).toBe(join(root, "_con.notes-0.45.2.tgz"));
    await runPackagedAsync(["extensions", "add", portablePackage], repo, env);
    expect(await runPackagedAsync(["con.notes", "version", "--project-id", project.id], repo, env)).toContain("0.45.2");
  } finally {
    if (host) await stopProcess(host.child);
    await closeFixtureRuntime(root, home);
    if (!registryClosed) await registry.close();
    await rm(root, { recursive: true, force: true });
  }
});
