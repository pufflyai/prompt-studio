import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import { packExtension, readContributionPreview } from "pstdio-extensions/distribution";
import { buildRegistryReleaseArtifacts } from "./release-runtime-artifact";

test("the release build exports deterministic public contribution rows from the packaged declaration", async () => {
  const temp = await mkdtemp(join(tmpdir(), "pstdio-release-preview-test-"));
  const root = resolve(import.meta.dir, "../..");
  try {
    await Bun.write(join(temp, "package.json"), JSON.stringify({
      name: "preview",
      publisher: "pstdio",
      version: "1.0.0",
      main: "./extension.ts",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
    }));
    await Bun.write(join(temp, "extension.ts"), `
      export default {
        commands: [{ id: "run", ref: { kind: "command", id: "run" }, title: "Run the command", run: () => "handler result",
          description: "private setting value" }],
      };
    `);
    const { manifest, sha256, bytes } = await packExtension(temp);
    const build = () => buildRegistryReleaseArtifacts(root, { ...manifest, sha256, bytes }, { runtime: false, preview: true });
    const first = (await build()).preview!;
    expect((await build()).preview).toEqual(first);
    const preview = readContributionPreview(first, { ...manifest, sha256 });
    expect(preview.contributions.groups).toContainEqual({
      key: "commands",
      rows: [{ id: "pstdio.preview.command.run", title: "Run the command" }],
    });
    const json = new TextDecoder().decode(first);
    expect(json).not.toContain("private setting value");
    expect(json).not.toContain("handler result");
    expect(json).not.toContain(temp);
  } finally {
    await rm(temp, { force: true, recursive: true });
  }
});

test("the shipping registry runtime and bundled starters use the shipping host's storage contract", async () => {
  const { extensionRuntimeHost, releaseExtensionApi } = await import("../release/extension-runtime-hosts");
  const temp = await mkdtemp(join(tmpdir(), "pstdio-release-storage-test-"));
  const root = resolve(import.meta.dir, "../..");
  try {
    await Bun.write(join(temp, "package.json"), JSON.stringify({
      name: "indexed",
      publisher: "pstdio",
      version: "1.0.0",
      main: "./extension.ts",
      engines: { pstdio: "^0.6.8 || ^0.7.0" },
    }));
    await Bun.write(join(temp, "extension.ts"), `
      export default {
        storageIndexes: [{ name: "notes", fields: { title: { path: ["title"], type: "string" } },
          orderBy: [{ field: "title", direction: "asc" }] }],
      };`);
    const { manifest, sha256, bytes } = await packExtension(temp);
    const artifacts = await buildRegistryReleaseArtifacts(
      root, { ...manifest, sha256, bytes }, { runtime: true, preview: true }, releaseExtensionApi,
    );
    expect(artifacts.runtime?.descriptor.host).toBe(extensionRuntimeHost(`bun-${process.platform}-${process.arch}`));
    expect(artifacts.preview).toBeDefined();
  } finally {
    await rm(temp, { force: true, recursive: true });
  }
});
