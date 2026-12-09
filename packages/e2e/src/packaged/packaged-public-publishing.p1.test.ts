import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderProjectInput } from "../helpers/folder-project";
import { runPackagedAsync } from "./packaged-helpers";
import { runtimeAuthorization, startPackagedServe, stopProcess } from "./packaged-serve-helpers";
import { writeRegistryNotes } from "./registry-notes.fixture";
import { startRegistryService } from "./registry-service.fixture";

test("every publisher uses the public CLI and unknown full IDs install from registry discovery", async () => {
  const root = await mkdtemp(join(tmpdir(), "public-extension-publishing-"));
  const registry = await startRegistryService();
  let host: Awaited<ReturnType<typeof startPackagedServe>> | undefined;
  try {
    const home = join(root, "home");
    const projectPath = join(root, "project");
    await mkdir(home);
    await mkdir(projectPath);
    for (const publisher of ["pstdio", "alice"] as const) {
      const source = join(root, publisher);
      await writeRegistryNotes(source, "1.0.0");
      const manifestFile = join(source, "package.json");
      await Bun.write(
        manifestFile,
        JSON.stringify({ ...(await Bun.file(manifestFile).json()), publisher, name: "public-probe" }),
      );
      const extensionFile = join(source, "extension.ts");
      await Bun.write(
        extensionFile,
        (await Bun.file(extensionFile).text()).replace(
          "commands:[",
          `commands:[{id:"install-peer",ref:{kind:"command",id:"install-peer"},title:"Install peer",cli:true,async run(ctx){await ctx.extensions.install(["alice.public-probe"]);return (await ctx.extensions.list({registryOrigins:true})).marketplace.map(item=>item.extensionId);}},`,
        ),
      );
      const output = await runPackagedAsync(["extensions", "publish", source, "--registry", registry.origin], root, {
        PSTDIO_HOME: home,
        PSX_PUBLISH_TOKEN: registry.publisherTokens[publisher],
      });
      expect(output).toContain(`Published ${publisher}.public-probe@1.0.0`);
      const versions = await (await fetch(`${registry.origin}/api/${publisher}/public-probe/versions`)).json();
      expect(versions.versions[0]).toMatchObject({
        preview: { schemaVersion: 1 },
        bundles: [expect.objectContaining({ sourceSha256: versions.versions[0].sha256 })],
      });
    }
    expect(await Bun.file(join(home, "runtime.json")).exists()).toBe(false);
    host = await startPackagedServe(home, { PSTDIO_EXTENSION_RELEASE_REF: `psx:${registry.origin}` });
    const headers = {
      ...runtimeAuthorization(host.descriptor),
      "content-type": "application/json",
      "x-pstdio-catalog-origins": "registry",
    };
    const created = await fetch(`${host.baseUrl}/v1/projects`, {
      method: "POST",
      headers,
      body: JSON.stringify(folderProjectInput({ name: "Public publishing" }, projectPath)),
    });
    expect(created.status).toBe(201);
    const project = await created.json();
    const env = { PSTDIO_HOME: home, PSTDIO_API_URL: host.baseUrl, PSTDIO_API_TOKEN: host.descriptor.token };
    const inventory = await (await fetch(`${host.baseUrl}/v1/projects/${project.id}/extensions`, { headers })).json();
    for (const publisher of ["pstdio", "alice"]) {
      expect(inventory.marketplace).toContainEqual(
        expect.objectContaining({
          extensionId: `${publisher}.public-probe`,
          origin: expect.objectContaining({ kind: "registry" }),
        }),
      );
    }
    await runPackagedAsync(["extensions", "add", "pstdio.public-probe"], projectPath, env);
    expect(
      await runPackagedAsync(["pstdio.public-probe", "install-peer", "--project-id", project.id], projectPath, env),
    ).toContain("alice.public-probe");
    const deadline = Date.now() + 15000;
    while (true) {
      const current = await (await fetch(`${host.baseUrl}/v1/projects/${project.id}/extensions`, { headers })).json();
      if (
        current.extensions.some(
          (entry: { extensionId: string; status: string }) =>
            entry.extensionId === "alice.public-probe" && entry.status === "loaded",
        )
      )
        break;
      if (Date.now() > deadline) throw new Error("The extension-context installation did not complete");
      await Bun.sleep(50);
    }
    for (const publisher of ["pstdio", "alice"])
      expect(
        await runPackagedAsync([`${publisher}.public-probe`, "version", "--project-id", project.id], projectPath, env),
      ).toContain("1.0.0");
    await runPackagedAsync(
      ["extensions", "withdraw", "alice.public-probe", "1.0.0", "--registry", registry.origin],
      root,
      { PSTDIO_HOME: home, PSX_PUBLISH_TOKEN: registry.publisherTokens.alice },
    );
    const withdrawn = await (await fetch(`${registry.origin}/api/alice/public-probe/versions`)).json();
    expect(withdrawn.versions[0].withdrawn).toBe(true);
    expect(
      await runPackagedAsync(["alice.public-probe", "version", "--project-id", project.id], projectPath, env),
    ).toContain("1.0.0");
  } finally {
    if (host) await stopProcess(host.child);
    await registry.close();
    await rm(root, { recursive: true, force: true });
  }
  // Includes the production PSX image and both publishers' credential-free preparation processes.
}, 120_000);
