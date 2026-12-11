import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import { stopExtensionPreparation } from "pstdio-extensions";
import { packExtensionSource } from "pstdio-extensions/distribution";
import { installDefaultExtensions } from "./default-extensions";

test("registry bootstrap retains a distinct initial tool for every publisher", async () => {
  const root = await mkdtemp(join(tmpdir(), "registry-defaults-"));
  const packages = new Map<string, Awaited<ReturnType<typeof packExtensionSource>>>();
  for (const [publisher, name] of [
    ["pstdio", "notes"],
    ["alice", "notes"],
  ]) {
    const path = join(root, publisher!);
    await mkdir(path);
    await Bun.write(
      join(path, "package.json"),
      JSON.stringify({
        publisher,
        name,
        version: "1.0.0",
        main: "extension.ts",
        engines: { pstdio: `^${EXTENSION_API_VERSION}` },
      }),
    );
    await Bun.write(join(path, "extension.ts"), "export default {};");
    packages.set(`${publisher}/${name}`, await packExtensionSource(path));
  }
  const registry = Bun.serve({
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      for (const [id, source] of packages) {
        if (path === `/api/${id}/versions`)
          return Response.json({ versions: [{ ...source.manifest, sha256: source.sha256, withdrawn: false }] });
        if (path === `/api/${id}/1.0.0/file`) return new Response(source.bytes);
      }
      return new Response(null, { status: 404 });
    },
  });
  try {
    const installed = await installDefaultExtensions({
      env: {
        ...process.env,
        PSTDIO_HOME: join(root, "home"),
        PSTDIO_DEFAULT_EXTENSIONS: JSON.stringify(["pstdio.notes", "alice.notes"]),
      },
      releaseRef: `psx:${registry.url.origin}`,
    });
    expect(installed.map((source) => source.metadata.id).sort()).toEqual(["alice.notes", "pstdio.notes"]);
    expect(new Set(installed.map((source) => source.targetPath)).size).toBe(2);
  } finally {
    await stopExtensionPreparation();
    await registry.stop();
    await rm(root, { recursive: true, force: true });
  }
});
