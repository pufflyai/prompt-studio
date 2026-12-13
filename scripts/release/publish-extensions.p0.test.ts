import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import { packageSha256, packExtensionSource } from "pstdio-extensions/distribution";

const repo = resolve(import.meta.dir, "../..");

test("metadata backfill republishes identical source without uploading prepared artifacts", async () => {
  const root = await mkdtemp(join(tmpdir(), "psx-metadata-backfill-"));
  const requests: { method: string; path: string; sha256: string }[] = [];
  const registry = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      requests.push({ method: request.method, path, sha256: packageSha256(await request.bytes()) });
      if (path === "/api/-/publish") return Response.json({ id: "alice.writing", version: "1.0.0" });
      return Response.json({ error: "The existing artifact is immutable" }, { status: 409 });
    },
  });
  try {
    const source = join(root, "source");
    const staged = join(root, "alice.writing@1.0.0");
    await mkdir(source);
    await mkdir(staged);
    await Bun.write(join(source, "extension.ts"), "export default {};");
    await Bun.write(
      join(source, "package.json"),
      JSON.stringify({
        name: "writing",
        version: "1.0.0",
        publisher: "alice",
        main: "extension.ts",
        engines: { pstdio: `^${EXTENSION_API_VERSION}` },
        extensionPack: ["pstdio.notes"],
      }),
    );
    const { bytes, sha256 } = await packExtensionSource(source);
    await Bun.write(join(staged, "package.tgz"), bytes);
    await Bun.write(join(root, "releases.json"), JSON.stringify(["alice.writing@1.0.0"]));
    const publisher = Bun.spawn(
      [process.execPath, "scripts/release/publish-extensions.ts", "publish", relative(repo, root)],
      {
        cwd: repo,
        env: {
          PATH: process.env.PATH,
          PSTDIO_HOME: join(root, "home"),
          PSTDIO_EXTENSION_REGISTRY: registry.url.origin,
          PSX_PUBLISH_TOKEN: "local-test-credential",
        },
        stdout: "pipe",
        stderr: "pipe",
        signal: AbortSignal.timeout(20_000),
      },
    );
    const [exit, stdout, stderr] = await Promise.all([
      publisher.exited,
      new Response(publisher.stdout).text(),
      new Response(publisher.stderr).text(),
    ]);
    if (exit !== 0) throw new Error(`Publication failed (exit ${exit}): ${stdout}\n${stderr}`);
    expect(requests).toEqual([{ method: "POST", path: "/api/-/publish", sha256 }]);
  } finally {
    await registry.stop(true);
    await rm(root, { recursive: true, force: true });
  }
}, 30_000);
