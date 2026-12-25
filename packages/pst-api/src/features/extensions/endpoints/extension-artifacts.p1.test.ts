import { describe, expect } from "bun:test";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testWithProjectFixture } from "../../../test-utils/test-project-home";
import { testHarnessId } from "../../harnesses/test-harness-registry";

const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02, 0x03]);
const testCase = testWithProjectFixture(async (handle, tempRoot) => {
  const { app } = handle;

  const writeExtension = (name: string, withMount: boolean) => {
    const extensionRoot = join(tempRoot, "extensions", name);
    mkdirSync(extensionRoot, { recursive: true });
    writeFileSync(
      join(extensionRoot, "package.json"),
      JSON.stringify({
        name,
        version: "1.0.0",
        displayName: name,
        publisher: "pstdio",
        main: "./extension.ts",
        engines: { pstdio: `^${handle.deps.extensionApiMode.apiVersion}` },
      }),
    );
    const mounts = withMount
      ? `artifactMounts: [{ id: "runs", ref: { kind: "artifact-mount", id: "runs" }, path: "runs", label: "Runs" }],`
      : "";
    writeFileSync(
      join(extensionRoot, "extension.ts"),
      `export default { ${mounts}
    commands: [{ id: "publish", ref: { kind: "command", id: "publish" }, title: "Publish",
      async run(ctx) {
        const mount = ctx.artifacts.mount("runs");
        await mount.writeText("published.html", "<h1>Published</h1>");
        return { html: await mount.readText("published.html") };
      }
    }]
  };`,
    );
    return extensionRoot;
  };

  const enableExtension = async (name: string, withMount: boolean) => {
    const sourcePath = writeExtension(name, withMount);
    const response = await app.request(`/v1/projects/${projectId}/extensions/installed/${name}/enable`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        displayName: name,
        extensionId: `pstdio.${name}`,
        manifest: { id: `pstdio.${name}`, name },
        name,
        sourceHash: null,
        sourceKind: "local_path",
        sourcePath,
        sourceRef: null,
        version: null,
      }),
    });
    expect(response.status).toBe(200);
    return ((await response.json()) as { instanceId: string }).instanceId;
  };

  const artifactsPath = (instanceId: string, mountId: string, resource: string, query = "") =>
    `/v1/projects/${projectId}/extensions/${instanceId}/artifacts/${mountId}/${resource}${query}`;

  const repoDir = join(tempRoot, "documents");
  mkdirSync(repoDir);
  const projectResponse = await app.request("/v1/projects", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: "Artifacts Project",
      agents: [testHarnessId("opencode")],
      initial_workspace: { provider_id: "pstdio.root", params: { path: repoDir } },
    }),
  });
  const projectId = ((await projectResponse.json()) as { id: string }).id;
  const labInstanceId = await enableExtension("lab", true);
  const otherInstanceId = await enableExtension("other", false);

  const mountRoot = join(repoDir, ".pstdio", "extension-storage", "pstdio.lab", "runs");
  mkdirSync(join(mountRoot, "a"), { recursive: true });
  writeFileSync(join(mountRoot, "a", "chart.png"), pngBytes);
  writeFileSync(join(mountRoot, "a", "summary.json"), '{"score":1}');
  writeFileSync(join(mountRoot, "vector.svg"), "<svg/>");
  return { app, projectId, mountRoot, labInstanceId, artifactsPath, tempRoot, otherInstanceId };
});
describe("extension artifact endpoints", () => {
  testCase("a project command can write to and read from its declared mount", async ({ app, projectId, mountRoot }) => {
    const response = await app.request(
      `/v1/projects/${projectId}/extensions/commands/pstdio.lab.command.publish/execute`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ params: {} }),
      },
    );
    expect(response.status).toBe(200);
    expect((await response.json()).outcome).toMatchObject({ status: "success", value: { html: "<h1>Published</h1>" } });
    expect(await Bun.file(join(mountRoot, "published.html")).text()).toBe("<h1>Published</h1>");
  });

  testCase(
    "lists artifact metadata with media types, optionally under a prefix",
    async ({ app, labInstanceId, artifactsPath }) => {
      const response = await app.request(artifactsPath(labInstanceId, "runs", "files"));
      expect(response.status).toBe(200);
      const { files } = (await response.json()) as { files: Array<Record<string, unknown>> };
      expect(files).toEqual([
        { path: "a/chart.png", size: pngBytes.byteLength, mediaType: "image/png" },
        { path: "a/summary.json", size: 11, mediaType: "application/json" },
        { path: "vector.svg", size: 6, mediaType: "image/svg+xml" },
      ]);

      const scoped = await app.request(artifactsPath(labInstanceId, "runs", "files", "?prefix=a/"));
      const scopedFiles = ((await scoped.json()) as { files: Array<{ path: string }> }).files;
      expect(scopedFiles.map((file) => file.path)).toEqual(["a/chart.png", "a/summary.json"]);

      const escaped = await app.request(artifactsPath(labInstanceId, "runs", "files", "?prefix=../"));
      expect(escaped.status).toBe(400);
    },
  );

  testCase(
    "reads text artifacts and rejects traversal and oversize reads",
    async ({ app, labInstanceId, mountRoot, artifactsPath }) => {
      const response = await app.request(artifactsPath(labInstanceId, "runs", "text", "?path=a/summary.json"));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ content: '{"score":1}' });

      const missing = await app.request(artifactsPath(labInstanceId, "runs", "text", "?path=a/missing.json"));
      expect(missing.status).toBe(404);

      const traversal = await app.request(
        artifactsPath(labInstanceId, "runs", "text", `?path=${encodeURIComponent("../../../etc/passwd")}`),
      );
      expect(traversal.status).toBe(404);

      writeFileSync(join(mountRoot, "big.txt"), Buffer.alloc(5 * 1024 * 1024 + 1));
      const oversize = await app.request(artifactsPath(labInstanceId, "runs", "text", "?path=big.txt"));
      expect(oversize.status).toBe(413);
      expect(((await oversize.json()) as { error: string }).error).toContain("5242880");
    },
  );

  testCase(
    "mints short-lived image URLs that serve allowlisted bytes through the asset realm",
    async ({ app, labInstanceId, artifactsPath }) => {
      const response = await app.request(
        artifactsPath(labInstanceId, "runs", "image-url", "?path=a/chart.png&webviewId=report"),
      );
      expect(response.status).toBe(200);
      const { url } = (await response.json()) as { url: string };
      expect(url).toMatch(/^\/v1\/extensions\/webviews\/.+\/artifacts\/\d+\/.+\/runs\/a\/chart\.png$/);

      const image = await app.request(url);
      expect(image.status).toBe(200);
      expect(image.headers.get("content-type")).toBe("image/png");
      expect(Buffer.from(await image.arrayBuffer())).toEqual(pngBytes);

      // The signature binds the mount: pointing the same URL at another mount fails.
      const tampered = await app.request(url.replace("/runs/", "/secrets/"));
      expect(tampered.status).toBe(404);
    },
  );

  testCase(
    "treats escaping links and paths beneath regular files as missing artifacts",
    async ({ app, tempRoot, labInstanceId, mountRoot, artifactsPath }) => {
      const outside = join(tempRoot, "outside.png");
      writeFileSync(outside, pngBytes);
      symlinkSync(outside, join(mountRoot, "linked.png"), "file");
      for (const path of ["linked.png", "a/chart.png/child.png"]) {
        const query = new URLSearchParams({ path, webviewId: "report" });
        const response = await app.request(artifactsPath(labInstanceId, "runs", "image-url", `?${query}`));
        expect(response.status).toBe(404);
      }
    },
  );

  testCase(
    "refuses image URLs for media types outside the raster allowlist",
    async ({ app, labInstanceId, artifactsPath }) => {
      const svg = await app.request(
        artifactsPath(labInstanceId, "runs", "image-url", "?path=vector.svg&webviewId=report"),
      );
      expect(svg.status).toBe(415);

      const missing = await app.request(
        artifactsPath(labInstanceId, "runs", "image-url", "?path=a/missing.png&webviewId=report"),
      );
      expect(missing.status).toBe(404);
    },
  );

  testCase(
    "resolves mounts only through the extension that defines them",
    async ({ app, labInstanceId, otherInstanceId, artifactsPath }) => {
      const unknownMount = await app.request(artifactsPath(labInstanceId, "secrets", "files"));
      expect(unknownMount.status).toBe(404);

      // "other" defines no mounts, so lab's mount is unreachable through it.
      const foreign = await app.request(artifactsPath(otherInstanceId, "runs", "files"));
      expect(foreign.status).toBe(404);

      const unknownInstance = await app.request(artifactsPath("00000000-0000-0000-0000-000000000000", "runs", "files"));
      expect(unknownInstance.status).toBe(404);
    },
  );
});
