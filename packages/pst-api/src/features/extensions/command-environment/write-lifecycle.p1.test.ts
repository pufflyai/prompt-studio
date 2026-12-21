import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProjectsDBService } from "pst-db";
import { createInvocationScope } from "pst-extensions";
import { artifactFilesFixture } from "../../../services/shared-files/artifact-files.fixture";
import { createTestCommandEnvironment } from "../../../test-utils/create-test-command-environment";
import { expectRejection } from "../../../test-utils/expect-rejection";
import { testWithApp } from "../../../test-utils/test-with-app";
import { createOpeningBoundaryFixture } from "../../projects/resource-opening-boundaries.test-fixture";
import { createArtifactMountWriteLedger } from "../artifact-mount-watch/write-ledger";
import { createResourcesApi } from "./resources";
import { createSessionsApi } from "./sessions";
import { createWorkspacesApi } from "./workspaces";

test("cancelling scoped reads leaves artifact, project and extension saves independent", async () => {
  const root = await mkdtemp(join(tmpdir(), "pstdio-scoped-save-"));
  const shared = await artifactFilesFixture();
  await createProjectsDBService(shared.db).create({ id: "p", name: "Scoped saves" });
  const controller = new AbortController();
  const workspace = Promise.withResolvers<Record<string, unknown>>();
  const environment = createTestCommandEnvironment(
    {
      ...shared.deps,
      artifactMountWrites: createArtifactMountWriteLedger(),
      workspaceService: { getDefault: () => workspace.promise },
    } as never,
    [
      {
        instance: { id: "instance" },
        installedSource: { id: "source", extension_id: "test.example", source_path: root },
      },
    ] as never,
    {
      extensionId: "test.example",
      name: "example",
      projectId: "p",
      project: { id: "p", name: "Project", shorthand: "P" },
      artifactMounts: [
        {
          extensionId: "test.example",
          localId: "docs",
          id: "test.example.docs",
          name: "example",
          relativePath: "docs",
        },
      ] as never,
    },
  );
  try {
    const scope = environment.withScope!(createInvocationScope({ parent: controller.signal, logger: console }));
    const mounts = [scope.artifacts.mount("docs"), scope.projectFiles!, scope.extensionFiles!];
    const saves = mounts.map((mount) => mount.writeText("draft.md", "Saved draft"));
    controller.abort();
    workspace.resolve({
      id: "home",
      project_id: "p",
      root_path: root,
      execution_kind: "local",
      provider_state: "ready",
      provider_capabilities_json: { files: "write" },
    });
    const results = await Promise.allSettled(saves);
    expect(results.map((result) => result.status)).toEqual(["fulfilled", "fulfilled", "fulfilled"]);
    for (const path of [
      ".pstdio/extension-storage/test.example/docs/draft.md",
      "draft.md",
      ".pstdio/extension-storage/test.example/draft.md",
    ]) {
      expect(await readFile(join(root, path), "utf8")).toBe("Saved draft");
    }
    for (const mount of mounts) await expectRejection(mount.readText("draft.md")).toThrow();
  } finally {
    await shared.close();
    await rm(root, { recursive: true, force: true });
  }
});

testWithApp("anchor edits keep their project checks after a reader is cancelled", async (open) => {
  const app = await open();
  const controller = new AbortController();
  controller.abort();
  try {
    const project = await app.deps.projectService.create({ name: "Own project" });
    const other = await app.deps.projectService.create({ name: "Other project" });
    const session = await app.deps.sessionService.create({ project_id: project.id, title: "Own", agent: "test" });
    const foreignSession = await app.deps.sessionService.create({
      project_id: other.id,
      title: "Foreign",
      agent: "test",
    });
    const workspace = await app.deps.workspaceService.createStandalone({ project_id: project.id });
    const foreignWorkspace = await app.deps.workspaceService.createStandalone({ project_id: other.id });
    const sessions = createSessionsApi(app.deps, { projectId: project.id, project, signal: controller.signal });
    const workspaces = createWorkspacesApi(app.deps, { projectId: project.id, signal: controller.signal }, {} as never);
    const anchor = { type: "project", id: project.id, extensionId: "pstdio" };
    for (const [api, service, ownId, foreignId] of [
      [sessions, app.deps.sessionService, session.id, foreignSession.id],
      [workspaces, app.deps.workspaceService, workspace.id, foreignWorkspace.id],
    ] as const) {
      await api.addAnchors(ownId, [anchor]);
      expect((await service.get(ownId))?.anchors_json).toEqual([
        app.deps.extensionApiMode.storage === "records"
          ? { ...anchor, projectId: project.id, role: "context" }
          : anchor,
      ]);
      await api.removeAnchors(ownId, [anchor]);
      expect((await service.get(ownId))?.anchors_json).toEqual([]);
      await expectRejection(api.addAnchors(foreignId, [anchor])).toThrow("not found");
      await expectRejection(api.removeAnchors(foreignId, [anchor])).toThrow("not found");
      await expectRejection(api.get(ownId)).toThrow();
    }
  } finally {
    await app.close();
  }
});

for (const operation of ["add", "remove", "removed"] as const) {
  test(`resource ${operation} writes outlive their cancelled reader`, async () => {
    const fixture = await createOpeningBoundaryFixture();
    try {
      await fixture.install("writer", '{resourceKinds:[{id:"item"}]}');
      const input = { projectId: fixture.project.id, extensionId: "example.writer" };
      const reader = createResourcesApi(fixture.deps, input);
      const source = { type: "item", id: "one" };
      const target = { type: "project", extensionId: "pstdio", id: fixture.project.id };
      if (operation !== "add") await reader.addAnchors(source, [target]);
      const controller = new AbortController();
      controller.abort();
      const writer = createResourcesApi(fixture.deps, { ...input, signal: controller.signal });
      if (operation === "add") await writer.addAnchors(source, [target]);
      if (operation === "remove") await writer.removeAnchors(source, [target]);
      if (operation === "removed") await writer.removed(source);
      const page = await reader.queryAnchors({ resource: source });
      expect(page.items).toHaveLength(operation === "add" ? 1 : 0);
      if (operation === "add") expect(page.items[0]?.target).toMatchObject(target);
      await expectRejection(writer.queryAnchors({ resource: source })).toThrow();
    } finally {
      await fixture.close();
    }
  });
}

test("cancelled resource writers retain project, owner and anchor policy checks", async () => {
  const fixture = await createOpeningBoundaryFixture();
  try {
    await fixture.install("writer", '{resourceKinds:[{id:"item"}]}');
    await fixture.install(
      "guard",
      `{commands:[{id:"check",title:"Check",run:()=>({allowed:false,reason:"Owner rejected"})}],
        resourceKinds:[{id:"protected",validateAnchors:{kind:"command",id:"check"}}]}`,
    );
    const foreign = await fixture.deps.projectService.create({ name: "Foreign" });
    const foreignWorkspace = await fixture.deps.workspaceService.createStandalone({ project_id: foreign.id });
    const controller = new AbortController();
    controller.abort();
    const writer = createResourcesApi(fixture.deps, {
      projectId: fixture.project.id,
      extensionId: "example.writer",
      signal: controller.signal,
    });
    const source = { type: "item", id: "one" };
    const foreignTarget = { type: "workspace", extensionId: "pstdio", id: foreignWorkspace.id };
    const protectedTarget = { type: "protected", extensionId: "example.guard", id: "one" };
    await expectRejection(writer.addAnchors(source, [foreignTarget])).toThrow("another project");
    await expectRejection(writer.removeAnchors(source, [foreignTarget])).toThrow("another project");
    await expectRejection(writer.addAnchors(source, [protectedTarget])).toThrow("Owner rejected");
    await expectRejection(writer.removeAnchors(source, [protectedTarget])).toThrow("Owner rejected");
    await expectRejection(writer.removed({ ...source, projectId: foreign.id })).toThrow("another project");
    await expectRejection(writer.removed({ ...source, extensionId: "example.guard" })).toThrow("another extension");
    await expectRejection(writer.removed({ type: "unknown", id: "one" })).toThrow("not owned");
  } finally {
    await fixture.close();
  }
});
