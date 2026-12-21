import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ResourceAnchor } from "pst-api-contracts/extension-kernel";
import { expectRejection } from "../../../test-utils/expect-rejection";
import { describeProjectApp } from "../../../test-utils/test-project-home";
import type { EndpointApp } from "../../../test-utils/test-with-app";
import { seedLinkedItems } from "./resource-items.fixture";
import { createSessionsApi } from "./sessions";
import { createWorkspacesApi } from "./workspaces";

const setup = async (app: EndpointApp, root: string) => {
  const project = await app.deps.projectService.create({ name: "Anchors" });
  const other = await app.deps.projectService.create({ name: "Other" });
  for (const [extensionId, kind] of [
    ["pstdio.planner", "ticket"],
    ["example.documents", "document"],
  ]) {
    const path = join(root, project.id, extensionId!);
    mkdirSync(path, { recursive: true });
    const manifest = {
      name: extensionId!.split(".").at(-1),
      publisher: extensionId!.split(".")[0],
      version: "1.0.0",
      main: "extension.ts",
      engines: { pstdio: `^${app.deps.extensionApiMode.apiVersion}` },
    };
    writeFileSync(join(path, "package.json"), JSON.stringify(manifest));
    writeFileSync(
      join(path, "extension.ts"),
      `export default ${JSON.stringify({ resourceKinds: [{ id: kind, ref: { kind: "resource-kind", id: kind } }] })}`,
    );
    await app.deps.extensionService.enableInstalledSourceForProject({
      projectId: project.id,
      extensionId: extensionId!,
      sourcePath: path,
      sourceKind: "local_path",
      name: manifest.name!,
      installName: manifest.name!,
      displayName: manifest.name!,
      manifest,
    });
  }
  await seedLinkedItems(app, project.id, "pstdio.planner", "ticket", ["one", "two", "three"]);
  await seedLinkedItems(app, project.id, "example.documents", "document", ["one"]);
  const { workspaceService, sessionService, eventBus } = app.deps;
  const deps = app.deps;
  return {
    project,
    stored: (ref: ResourceAnchor) =>
      app.deps.extensionApiMode.storage === "legacy"
        ? ref
        : { ...ref, extensionId: ref.extensionId ?? "pstdio.planner", projectId: project.id, role: "context" as const },
    other,
    eventBus,
    workspaceService,
    sessionService,
    workspaces: createWorkspacesApi(deps, { projectId: project.id }, {} as never),
    sessions: createSessionsApi(deps, {
      projectId: project.id,
      project: { id: project.id, name: project.name, shorthand: "AN" },
    }),
  };
};

describeProjectApp("session and workspace anchor changes", (register) => {
  let app: EndpointApp;
  let root: string;
  register((host, temp) => {
    app = host;
    root = temp;
  });
  for (const target of ["workspace", "session"] as const) {
    test(`${target} creation resolves an ownerless Planner ticket before storing the link`, async () => {
      const env = await setup(app, root);
      const project_id = env.project.id;
      const anchor = { type: "ticket", id: "one", label: "One" };
      const created =
        target === "workspace"
          ? await env.workspaceService.createStandalone({ project_id, anchors: [anchor] })
          : await env.sessionService.create({ project_id, title: "Created", agent: "test", anchors: [anchor] });
      expect(created.anchors_json).toEqual([env.stored(anchor)]);
      const api = target === "workspace" ? env.workspaces : env.sessions;
      await api.removeAnchors(created.id, [anchor]);
      expect((await api.get(created.id))?.anchors_json).toEqual([]);
    });
    test(`${target} anchors merge, replace and remove by resource identity within the project`, async () => {
      const env = await setup(app, root);
      const create = async (projectId: string) =>
        target === "workspace"
          ? env.workspaceService.createStandalone({ project_id: projectId })
          : env.sessionService.create({ project_id: projectId, title: "Anchors", agent: "test" });
      const api = target === "workspace" ? env.workspaces : env.sessions;
      const owned = await create(env.project.id);
      const foreign = await create(env.other.id);
      const first = { type: "ticket", id: "one", label: "First" };
      const second = { type: "ticket", id: "two" };
      const differentType = { type: "document", id: "one", extensionId: "example.documents" };
      await api.addAnchors(owned.id, [first, second, differentType]);
      const added = await api.get(owned.id);
      expect(added?.updated_at).not.toBe(owned.updated_at);
      await api.addAnchors(owned.id, [first]);
      expect((await api.get(owned.id))?.updated_at).toBe(added?.updated_at);
      const replacement = { ...first, label: "Updated" };
      await api.addAnchors(owned.id, [replacement, replacement]);
      expect((await api.get(owned.id))?.anchors_json).toEqual([differentType, replacement, second].map(env.stored));
      await api.removeAnchors(owned.id, [first]);
      await api.removeAnchors(owned.id, [first]);
      expect((await api.get(owned.id))?.anchors_json).toEqual([differentType, second].map(env.stored));
      await expectRejection(api.addAnchors(foreign.id, [first])).toThrow("not found");
      await expectRejection(api.removeAnchors(foreign.id, [first])).toThrow("not found");
      await expectRejection(api.addAnchors("missing", [first])).toThrow("not found");
      await expectRejection(api.removeAnchors("missing", [first])).toThrow("not found");
      expect(env.eventBus.getSince(0).at(-1)).toMatchObject({
        table: target === "workspace" ? "workspaces" : "sessions",
        op: "set",
        data: { id: owned.id, anchors_json: [differentType, second].map(env.stored) },
      });
    });

    test(`${target} preserves concurrent anchor changes`, async () => {
      const env = await setup(app, root);
      const resource =
        target === "workspace"
          ? await env.workspaceService.createStandalone({ project_id: env.project.id })
          : await env.sessionService.create({ project_id: env.project.id, title: "Concurrent", agent: "test" });
      const api = target === "workspace" ? env.workspaces : env.sessions;
      const one = { type: "ticket", id: "one" };
      const two = { type: "ticket", id: "two" };
      const three = { type: "ticket", id: "three" };
      await Promise.all([api.addAnchors(resource.id, [one]), api.addAnchors(resource.id, [two])]);
      const linked = (await api.get(resource.id))?.anchors_json;
      expect(linked).toHaveLength(2);
      expect(linked).toEqual(expect.arrayContaining([one, two].map(env.stored)));
      await Promise.all([api.removeAnchors(resource.id, [one]), api.addAnchors(resource.id, [three])]);
      expect((await api.get(resource.id))?.anchors_json).toEqual([three, two].map(env.stored));
      await Promise.all([api.removeAnchors(resource.id, [two]), api.removeAnchors(resource.id, [three])]);
      expect((await api.get(resource.id))?.anchors_json).toEqual([]);
    });

    test(`${target} skips unchanged anchor removals`, async () => {
      const env = await setup(app, root);
      const resource =
        target === "workspace"
          ? await env.workspaceService.createStandalone({ project_id: env.project.id })
          : await env.sessionService.create({ project_id: env.project.id, title: "Unchanged", agent: "test" });
      const api = target === "workspace" ? env.workspaces : env.sessions;
      const service = target === "workspace" ? env.workspaceService : env.sessionService;
      const anchor = { type: "ticket", id: "one" };
      await api.addAnchors(resource.id, [anchor]);
      const before = await service.get(resource.id);
      const sequence = env.eventBus.seq;
      await api.removeAnchors(resource.id, []);
      await api.removeAnchors(resource.id, [
        { type: "ticket", id: "missing" },
        { type: "document", id: "one", extensionId: "example.documents" },
      ]);
      expect(await service.get(resource.id)).toEqual(before);
      expect(env.eventBus.getSince(sequence)).toEqual([]);

      await Promise.all([api.removeAnchors(resource.id, [anchor]), api.removeAnchors(resource.id, [anchor])]);
      expect((await api.get(resource.id))?.anchors_json).toEqual([]);
      expect(env.eventBus.getSince(sequence).filter((event) => event.table === "resource_anchor_events")).toHaveLength(
        1,
      );
      const removed = await service.get(resource.id);
      await api.removeAnchors(resource.id, [anchor]);
      expect(await service.get(resource.id)).toEqual(removed);
      expect(env.eventBus.getSince(sequence).filter((event) => event.table === "resource_anchor_events")).toHaveLength(
        1,
      );
    });
  }
});
