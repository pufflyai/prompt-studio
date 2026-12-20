import { expect, test } from "bun:test";
import { createMemoryRepoFiles, makeCommandArgs } from "@pstdio/sdk/testing";
import { deleteResource, renameResource, resolvePath, resolveResource, resolveResources } from "./artifact-actions";
import { artifactStorage } from "./artifact-storage.fixture";
import { commands } from "./commands";
import { artifact as artifactKind } from "./resource-kinds";

const fixture = async () => {
  const storage = artifactStorage();
  const files = createMemoryRepoFiles();
  const snapshots = createMemoryRepoFiles();
  await files.writeText("page.html", "<title>Original report</title>");
  const [ctx] = makeCommandArgs({
    storage,
    params: {},
    overrides: {
      resources: { removed: async () => {} },
      projectFiles: files,
      artifacts: { mount: () => snapshots },
    },
  });
  const artifact = await commands.publish.run(ctx, { file_path: "page.html" });
  return { ctx, artifact, files, snapshots };
};

// The first publish and rename took 6.7 seconds on a Windows release worker.
// Match the Windows CI allowance when PSX runs this test directly with Bun.
test(
  "renames the selected artifact through its stable resource identity",
  async () => {
    const { ctx, artifact } = await fixture();
    const result = await renameResource.run(ctx, { artifactId: artifact.artifactId, name: "Launch plan" });
    expect(result.artifactId).toBe(artifact.artifactId);
    expect(result.url).toBe(artifact.url);
    expect((await commands.list.run(ctx, {}))[0].title).toBe("Launch plan");
    expect(await resolveResource.run(ctx, { artifactId: artifact.artifactId })).toMatchObject({
      id: artifact.artifactId,
      label: "Launch plan",
      type: "artifact",
      projectId: ctx.projectId,
    });
  },
  process.platform === "win32" ? 15_000 : undefined,
);

test("batch resolution supplies current labels and artifact navigation while omitting missing or foreign resources", async () => {
  const { ctx, artifact } = await fixture();
  await renameResource.run(ctx, { artifactId: artifact.artifactId, name: "Renamed prototype" });
  const ref = {
    type: "artifact",
    id: artifact.artifactId,
    extensionId: "pstdio.artifacts",
    projectId: ctx.projectId,
  };
  const result = await resolveResources.run(ctx, {
    resources: [
      ref,
      { ...ref, id: "missing" },
      { ...ref, projectId: "other" },
      { ...ref, extensionId: "other.owner" },
      ref,
    ],
  });
  expect(result).toHaveLength(1);
  expect(result[0]).toMatchObject({
    resource: { id: artifact.artifactId, label: "Renamed prototype", icon: "file-code" },
    target: { kind: "page", page: { extensionId: "pstdio.artifacts", id: "artifact" } },
  });
});

test("deletes only the selected artifact and its saved revisions", async () => {
  const { ctx, artifact, snapshots } = await fixture();
  await deleteResource.run(ctx, { artifactId: artifact.artifactId });
  expect(await commands.list.run(ctx, {})).toEqual([]);
  expect(await snapshots.list()).toEqual([]);
});

test("resolves an unknown artifact as missing", async () => {
  const { ctx } = await fixture();

  expect(await resolveResource.run(ctx, { artifactId: "missing" })).toBeNull();
});

test("resolves a deleted artifact as missing", async () => {
  const { ctx, artifact } = await fixture();
  await deleteResource.run(ctx, { artifactId: artifact.artifactId });

  expect(await resolveResource.run(ctx, { artifactId: artifact.artifactId })).toBeNull();
});

test("snapshot paths open the artifact that owns the revision", async () => {
  const { ctx, artifact, files } = await fixture();
  await files.writeText("page.html", "<title>Updated report</title>");
  await commands.publish.run(ctx, { file_path: "page.html", url: artifact.url });
  const [claim] = artifactKind.paths ?? [];
  const resolve = (path: string) => resolvePath.run(ctx, { path: `${claim.prefix}${path}`, workspaceId: "workspace" });

  expect(claim.prefix).toBe(".pstdio/extension-storage/pstdio.artifacts/sites/");
  expect(resolvePath.id).toBe(claim.resolve.id);
  expect(await resolve(`${artifact.revisionId}.html`)).toMatchObject({
    resource: { type: "artifact", id: artifact.artifactId, label: "Updated report", projectId: ctx.projectId },
    target: {
      kind: "page",
      resource: { type: "artifact", id: artifact.artifactId },
    },
  });
  expect(await resolve("missing.html")).toBeNull();
  expect(await resolve(`${artifact.revisionId}.txt`)).toBeNull();
  await deleteResource.run(ctx, { artifactId: artifact.artifactId });
  expect(await resolve(`${artifact.revisionId}.html`)).toBeNull();
});
