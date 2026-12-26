import { expect, test } from "bun:test";
import type { ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { savedViewsKind } from "@pstdio/sdk/extensions";
import { recordsExtensionApi } from "pst-api-contracts/extension-host";
import { folderProjectInput } from "../helpers/folder-project";
import { runtimeAuthorization, startPackagedServe, stopProcess } from "./packaged-serve-helpers";
import { setupPackagedSmokeTests } from "./packaged-smoke-setup";

setupPackagedSmokeTests();

test("packaged extension commands share project saved views", async () => {
  const root = mkdtempSync(join(tmpdir(), "packaged-extension-views-"));
  let child: ChildProcess | undefined;
  try {
    const source = join(root, "views");
    mkdirSync(source);
    writeFileSync(
      join(source, "package.json"),
      JSON.stringify({
        name: "views",
        publisher: "test",
        version: "1.0.0",
        main: "./extension.ts",
        engines: { pstdio: `^${recordsExtensionApi.apiVersion}` },
      }),
    );
    writeFileSync(
      join(source, "extension.ts"),
      `
export default {
 storage:${JSON.stringify({ kinds: { view: savedViewsKind } })},
 views:[{id:"tasks",ref:{kind:"view",id:"tasks"},title:"Tasks",body:{kind:"kanban",views:{kind:"view"},query:()=>({rows:[]})}}],
 settingsPanels:[{id:"workflow",ref:{kind:"settings-panel",id:"workflow"},view:{kind:"view",id:"tasks"},slot:{extensionId:"pstdio",kind:"settings-panel",id:"extension.settings"}}],
 commands:[{id:"save",ref:{kind:"command",id:"save"},title:"Save",mutating:true,params:{},async run(ctx){
   const board={kind:"view",id:"tasks"};
   const created=await ctx.views.create(board,{title:"Team work",filter:{conjunction:"and",rules:[{attributeId:"title",condition:"contains",value:"Ready"}]}});
   await ctx.views.setDefault(board,created.id);
   return ctx.views.list(board);
 }}]
};`,
    );
    const runtime = await startPackagedServe(root, { PSTDIO_DEFAULT_EXTENSIONS: "[]" });
    child = runtime.child;
    const headers = { ...runtimeAuthorization(runtime.descriptor), "content-type": "application/json" };
    const response = await fetch(`${runtime.baseUrl}/v1/projects`, {
      method: "POST",
      headers,
      body: JSON.stringify(folderProjectInput({ name: "Views" }, root)),
    });
    expect(response.status).toBe(201);
    const project = (await response.json()) as { id: string };
    const base = `${runtime.baseUrl}/v1/projects/${project.id}`;
    const enabled = await fetch(`${base}/extensions/installed/views/enable`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        displayName: "Views",
        extensionId: "test.views",
        manifest: { id: "test.views", name: "views" },
        name: "views",
        sourceHash: null,
        sourceKind: "local_path",
        sourcePath: source,
        sourceRef: null,
        version: null,
      }),
    });
    expect(enabled.status).toBe(200);
    const metadataResponse = await fetch(`${base}/extensions/ui`, { headers });
    expect(metadataResponse.status).toBe(200);
    const metadata = await metadataResponse.json();
    expect(metadata.settingsPanels).toContainEqual(
      expect.objectContaining({
        extensionId: "test.views",
        slot: expect.objectContaining({ id: "extension.settings" }),
      }),
    );
    const executed = await fetch(`${base}/extensions/commands/test.views.command.save/execute`, {
      method: "POST",
      headers,
      body: JSON.stringify({ params: {} }),
    });
    const result = await executed.json();
    expect(result.outcome.status, JSON.stringify(result)).toBe("success");
    const persisted = await (await fetch(`${base}/boards/test.views.view.tasks/views/query`, { headers })).json();
    expect({ views: persisted.items, defaultViewId: persisted.defaultViewId }).toEqual(result.outcome.value);
    expect(persisted.items.find((view: { id: string }) => view.id === persisted.defaultViewId)).toMatchObject({
      title: "Team work",
      filter: { conjunction: "and", rules: [{ attributeId: "title", condition: "contains", value: "Ready" }] },
    });
  } finally {
    if (child) await stopProcess(child);
    rmSync(root, { recursive: true, force: true });
  }
});
