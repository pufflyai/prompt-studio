import { expect, mock } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expectRejection } from "../../../test-utils/expect-rejection";
import { testWithApp } from "../../../test-utils/test-with-app";
import { seedLinkedItems } from "./resource-items.fixture";
import { createResourcesApi } from "./resources";

testWithApp("resource batches use enabled owners, preserve identity, and resolve host workspaces", async (open) => {
  const root = mkdtempSync(join(tmpdir(), "resource-resolution-"));
  const app = await open();
  try {
    const project = await app.deps.projectService.create({ name: "Resources" });
    const sourcePath = join(root, "notes");
    mkdirSync(sourcePath);
    const manifest = {
      name: "notes",
      publisher: "example",
      version: "1.0.0",
      main: "extension.ts",
      engines: { pstdio: `^${app.deps.extensionApiMode.apiVersion}` },
    };
    writeFileSync(join(sourcePath, "package.json"), JSON.stringify(manifest));
    writeFileSync(
      join(sourcePath, "extension.ts"),
      `export default {
      ${app.deps.extensionApiMode.storage === "records" ? "storage:{kinds:{calls:{}}}," : ""}
      commands: [{ id: "resolve", title: "Resolve", ref: {kind:"command",id:"resolve"}, async run(ctx, params) {
        const value={count:params.resources.length};
        if(ctx.storage.collection) await ctx.storage.collection("calls").put("last",value);
        else await ctx.storage.records.commit({operationId:crypto.randomUUID(), edits:[{kind:"calls",id:"last",replace:value}]});
        return params.resources.filter(r => r.id !== "missing").map(r => ({
          resource: {...r, label:"Current " + r.id, icon:"file-text", metadata:{batchSize:params.resources.length}, ...(r.id === "spoof" ? {extensionId:"other.owner"} : {})},
          target: {kind:"page",page:{kind:"page",id:r.id === "no-destination" ? "missing" : "notes"},resource:r}
        }));
      }}],
      views: [{id:"notes",ref:{kind:"view",id:"notes"},title:"Notes",body:{kind:"controls",query:async()=>({fields:[],values:{}})}}],
      pages: [{id:"collection",ref:{kind:"page",id:"collection"},title:"Notes",path:"collection",slots:[],panels:{},mode:{extensionId:"pstdio",kind:"mode",id:"project"},main:{kind:"panels"}}, {id:"notes",ref:{kind:"page",id:"notes"},title:"Notes",path:"notes",slots:[],panels:{},parent:{kind:"page",id:"collection"},mode:{extensionId:"pstdio",kind:"mode",id:"project"},resource:{kinds:[{kind:"resource-kind",id:"note"},{kind:"resource-kind",id:"draft"}]},main:{kind:"view",view:{kind:"view",id:"notes"},cardinality:"one"}}],
      resourceKinds: ["note","draft"].map(id => ({id,ref:{kind:"resource-kind",id},resolveMany:{kind:"command",id:"resolve"}}))
    };`,
    );
    const installed = await app.deps.extensionService.enableInstalledSourceForProject({
      projectId: project.id,
      sourcePath,
      sourceKind: "local_path",
      name: "notes",
      installName: "notes",
      extensionId: "example.notes",
      displayName: "Notes",
      manifest,
    });
    const api = createResourcesApi(app.deps, { projectId: project.id, extensionId: "example.caller" });
    const ref = (id: string, type = "note") => ({
      id,
      type,
      extensionId: "example.notes",
      projectId: project.id,
      label: "Saved",
    });
    const workspace = await app.deps.workspaceService.createStandalone({
      project_id: project.id,
      name: "Current workspace",
    });
    await seedLinkedItems(app, project.id, "example.notes", "note", ["one", "two"]);
    await api.addAnchors(ref("one"), [ref("two", "draft")]);
    const catalogReads = mock(app.deps.extensionRuntimeCatalog.get);
    const reader = createResourcesApi(
      { ...app.deps, extensionRuntimeCatalog: { ...app.deps.extensionRuntimeCatalog, get: catalogReads } },
      { projectId: project.id, extensionId: "example.caller" },
    );
    const linked = await reader.queryAnchorsMany({ resources: [ref("one"), ref("two", "draft")], direction: "both" });
    expect(catalogReads).not.toHaveBeenCalled();
    expect(linked.items).toHaveLength(1);
    expect(linked.nextCursor).toBeNull();
    const debug = await app.deps.extensionRuntimeCatalog.get(project.id);
    expect(debug.runtime.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const result = await api.resolveMany([
      ref("one"),
      ref("two", "draft"),
      ref("one"),
      ref("missing"),
      ref("spoof"),
      ref("no-destination"),
      { type: "workspace", id: workspace.id, extensionId: "pstdio" },
    ]);
    expect(result).toHaveLength(4);
    expect(result.find((r) => r.resource.id === "one")).toMatchObject({
      resource: { label: "Current one", icon: "file-text", extensionId: "example.notes", metadata: { batchSize: 5 } },
      target: { page: { extensionId: "example.notes", id: "notes" } },
    });
    expect(result.find((r) => r.resource.id === workspace.id)).toMatchObject({
      resource: { label: "Current workspace", extensionId: "pstdio" },
    });
    const worktree = await app.deps.workspaceService.createStandalone({
      project_id: project.id,
      provider_id: "pstdio.worktree",
    });
    const [worktreeLink] = await api.resolveMany([
      { type: "workspace", id: worktree.id, extensionId: "pstdio", metadata: { workspaceSupportsDiff: false } },
    ]);
    expect(worktreeLink).toMatchObject({
      resource: {
        metadata: { workspaceProviderState: "ready", workspaceSupportsDiff: true, workspaceType: "worktree" },
      },
    });
    expect(result.find((r) => r.resource.id === "no-destination")?.target).toBeUndefined();
    await expectRejection(api.resolveMany([{ ...ref("one"), projectId: "another-project" }])).toThrow(
      "another project",
    );
    await expectRejection(api.resolveMany(Array.from({ length: 101 }, () => ref("one")))).toThrow("100");
    await app.deps.extensionService.setProjectExtensionEnabled(installed.instance.id, false);
    expect(await api.resolveMany([ref("one")])).toEqual([]);
  } finally {
    await app.close();
    rmSync(root, { recursive: true, force: true });
  }
});

testWithApp(
  "published historical resource resolver declarations and outputs expose canonical owned refs",
  async (open) => {
    const root = mkdtempSync(join(tmpdir(), "resource-rename-"));
    const app = await open();
    try {
      const project = await app.deps.projectService.create({ name: "Resources" });
      const manifest = {
        name: "pstdio-notes",
        publisher: "pstdio",
        version: "1.0.0",
        main: "extension.ts",
        engines: { pstdio: `^${app.deps.extensionApiMode.apiVersion}` },
      };
      writeFileSync(join(root, "package.json"), JSON.stringify(manifest));
      writeFileSync(
        join(root, "extension.ts"),
        `export default {
      commands:[{ id:"resolve",ref:{kind:"command",id:"resolve"},title:"Resolve",run:async(ctx,p)=>p.resources.map(r=>({resource:{...r,extensionId:"pstdio.pstdio-notes",label:"Retained"}})) }],
      resourceKinds:[{id:"note",ref:{kind:"resource-kind",id:"note"},resolveMany:{kind:"command",extensionId:"pstdio.pstdio-notes",id:"resolve"}}]
    }`,
      );
      await app.deps.extensionService.enableInstalledSourceForProject({
        projectId: project.id,
        sourcePath: root,
        sourceKind: "local_path",
        name: "pstdio-notes",
        installName: "pstdio-notes",
        extensionId: "pstdio.pstdio-notes",
        displayName: "Notes",
        manifest,
      });
      const api = createResourcesApi(app.deps, { projectId: project.id, extensionId: "example.caller" });
      expect(
        await api.resolveMany([
          { extensionId: "pstdio.pstdio-notes", projectId: project.id, type: "note", id: "stable" },
        ]),
      ).toMatchObject([{ resource: { extensionId: "pstdio.notes", id: "stable", label: "Retained" } }]);
    } finally {
      await app.close();
      rmSync(root, { recursive: true, force: true });
    }
  },
);
