import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
import { packageSha256, packExtensionSource, starterExtensionIds } from "pst-extensions/distribution";

import { extensionReleaseTargets } from "./extension-release-targets";

const repo = resolve(import.meta.dir, "../..");

test("GitHub is eligible for PSX publication and remains an optional install", async () => {
  const id = "pstdio.github";
  expect(await extensionReleaseTargets(repo, [id])).toMatchObject([{ id, dir: "extensions/github" }]);
  expect(starterExtensionIds).not.toContain(id);
});

test("native preparation rejects a runner with the wrong Bun architecture", () => {
  const otherArch = process.arch === "arm64" ? "x64" : "arm64";
  const target = `${process.platform}-${otherArch}`;
  const result = Bun.spawnSync([process.execPath, "scripts/release/publish-extensions.ts", "prepare", "unused"], {
    cwd: repo,
    env: { PSTDIO_EXTENSION_REGISTRY: "http://127.0.0.1:1", PSTDIO_RELEASE_EXTENSION_TARGET: target },
  });
  expect(result.exitCode).not.toBe(0);
  expect(result.stderr.toString()).toContain(`Release target ${target} does not match the running Bun host`);
});

test.each([
  "backfill",
  "unexpected release",
  "short retry",
  "short new",
  "short changed",
] as const)("validates staged source for %s", async (scenario) => {
  const root = await mkdtemp(join(tmpdir(), "psx-metadata-backfill-"));
  const requests: { method: string; path: string; sha256: string }[] = [];
  const short = scenario.startsWith("short");
  let storedHash: string;
  const registry = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      requests.push({ method: request.method, path, sha256: packageSha256(await request.bytes()) });
      if (path === "/api/alice/writing/versions") {
        const release = {
          id: "alice.writing",
          version: "1.0.0",
          sha256: storedHash,
          enginesPstdio: "^0.6.7",
          withdrawn: false,
        };
        return Response.json({ versions: scenario === "short new" ? [] : [release] });
      }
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
        engines: short ? { pst: "^0.6.7" } : { pstdio: `^${EXTENSION_API_VERSION}` },
        extensionPack: ["pstdio.notes"],
      }),
    );
    const { bytes, sha256 } = await packExtensionSource(source);
    storedHash = scenario === "short changed" ? "a".repeat(64) : sha256;
    await Bun.write(join(staged, "package.tgz"), bytes);
    const releases = ["alice.writing@1.0.0"];
    if (scenario === "unexpected release") releases.push("alice.notes@1.0.0");
    await Bun.write(join(root, "releases.json"), JSON.stringify(releases));
    await Bun.write(join(root, "selection.json"), JSON.stringify([{ id: "alice.writing", version: "1.0.0", sha256 }]));
    const publisher = Bun.spawn(
      [process.execPath, "scripts/release/publish-extensions.ts", "publish", relative(repo, root)],
      {
        cwd: repo,
        env: {
          PATH: process.env.PATH,
          PSTDIO_HOME: join(root, "home"),
          PSTDIO_EXTENSION_REGISTRY: registry.url.origin,
          PSTDIO_RELEASE_EXTENSION_IDS: "alice.writing",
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
    if (short) {
      expect(requests.shift()).toMatchObject({ method: "GET", path: "/api/alice/writing/versions" });
    }
    if (scenario === "backfill" || scenario === "short retry") {
      if (exit !== 0) throw new Error(`Publication failed (exit ${exit}): ${stdout}\n${stderr}`);
      expect(requests).toEqual([{ method: "POST", path: "/api/-/publish", sha256 }]);
    } else {
      expect(exit).not.toBe(0);
      expect(stderr).toContain(short ? "0.6.8" : "Unexpected staged release: alice.notes@1.0.0.");
      expect(requests).toEqual([]);
    }
  } finally {
    await registry.stop(true);
    await rm(root, { recursive: true, force: true });
  }
}, 30_000);
