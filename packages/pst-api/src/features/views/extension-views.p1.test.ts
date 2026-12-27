import { expect } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { savedViewsKind } from "@pstdio/sdk/extensions";
import { folderProjectInput } from "../../test-utils/folder-project-input";
import { testWithProjectFixture } from "../../test-utils/test-project-home";

const testCase = testWithProjectFixture((handle, root) => ({ handle, root }));
for (const kind of ["kanban", "resourceList", "pagedResourceList", "pagedDataTable"]) {
  testCase(`${kind} extension commands manage the same saved views as the project API`, async ({ handle, root }) => {
    const records = handle.deps.extensionApiMode.storage === "records";
    const dataTable = kind === "pagedDataTable";
    const resourceList = kind !== "kanban" && !dataTable;
    const legacy = kind === "kanban";
    const owner = legacy ? "pstdio.notes" : "test.views";
    const declaredOwner = legacy ? "pstdio.pstdio-notes" : owner;
    const name = legacy ? "pstdio-notes" : "views";
    const paged = kind.startsWith("paged");
    const listKind = resourceList ? "resourceList" : "kanban";
    const bodyKind = dataTable ? "dataTable" : listKind;
    const source = join(root, "views");
    mkdirSync(source);
    writeFileSync(
      join(source, "package.json"),
      JSON.stringify({
        name,
        publisher: legacy ? "pstdio" : "test",
        version: "1.0.0",
        main: "./extension.ts",
        engines: { pstdio: `^${handle.deps.extensionApiMode.apiVersion}` },
      }),
    );
    writeFileSync(
      join(source, "extension.ts"),
      `
const board={kind:"view",id:"tasks",extensionId:${JSON.stringify(declaredOwner)}};
const settings=${dataTable ? '{grouping:"none",rowNumbers:true,wrapRows:false,showStats:false,hiddenColumns:[],columnOrder:[]}' : `{viewMode:"${resourceList ? "list" : "board"}",columnGrouping:"none",rowGrouping:"none",displayProperties:[],${resourceList ? "showChildren:false" : ""}}`};
const filter={conjunction:"and",rules:[{attributeId:"title",condition:"contains",value:"Ready"}]};
export default {
 ${records ? `storage:${JSON.stringify({ kinds: { view: savedViewsKind } })},` : ""}
 views:["tasks","other"].map(id=>({id,ref:{kind:"view",id},title:id,body:{kind:"${bodyKind}",${records ? 'views:{kind:"view"},' : ""}${dataTable ? 'columns:[{id:"title",label:"Title",type:"string"}],' : ""}${paged ? 'queryMode:"paged",' : ""}query:(_ctx,{page})=>{${paged ? 'if(!page || page.limit < 1 || page.offset !== 0 || page.search !== "" || !Array.isArray(page.fields)) throw Error("Missing bounded schema request");' : ""}return {rows:[]${paged ? ',page:{revision:"empty",cursor:null,total:0,filteredTotal:0,groups:[]}' : ""}};}}})),
 commands:[{id:"exercise",ref:{kind:"command",id:"exercise"},title:"Exercise",mutating:true,params:{},async run(ctx){
   const initial=await ctx.views.list(board);
   const created=await ctx.views.create(board,{title:"Ready",settings,filter,sorts:[]});
   let invalidCreate=false, invalidUpdate=false;
   try {await ctx.views.create(board,{title:"  "});} catch {invalidCreate=true;}
   try {await ctx.views.update(board,created.id,{title:"  "});} catch {invalidUpdate=true;}
   await ctx.views.update(board,created.id,{title:"  Ready work  "});
   await ctx.views.setDefault(board,created.id);
   await ctx.views.reorder(board,[created.id,...initial.views.map(view=>view.id)]);
   const saved=await ctx.views.list(board);
   const other=await ctx.views.list({kind:"view",id:"other"});
   let outsideBoard;
   try {await ctx.views.update(board,other.views[0].id,{title:"Wrong board"});}
   catch(error){outsideBoard=error.message;}
   await ctx.views.remove(board,created.id);
   let lastView;
   try {await ctx.views.remove(board,initial.views[0].id);}
   catch(error){lastView=error.message;}
   return {saved,remaining:await ctx.views.list(board),other:await ctx.views.list({kind:"view",id:"other"}),outsideBoard,lastView,invalidCreate,invalidUpdate};
 }}]
};`,
    );

    const created = await handle.app.request("/v1/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(folderProjectInput({ name: "Views" })),
    });
    const projectId = (await created.json()).id;
    const request = (path: string, body?: object) =>
      handle.app.request(`/v1/projects/${projectId}${path}`, {
        method: body ? "POST" : "GET",
        headers: { "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    const enabled = await request("/extensions/installed/views/enable", {
      displayName: "Views",
      extensionId: declaredOwner,
      manifest: { id: declaredOwner, name },
      name,
      sourceHash: null,
      sourceKind: "local_path",
      sourcePath: source,
      sourceRef: null,
      version: null,
    });
    expect(enabled.status).toBe(200);
    const metadata = await request("/extensions/ui");
    expect(metadata.status).toBe(200);
    const ui = await metadata.json();
    expect(Object.hasOwn(ui, "requiresSavedViewKind")).toBe(records);
    expect(ui.requiresSavedViewKind === true).toBe(records);
    const result = await (
      await request(`/extensions/commands/${owner}.command.exercise/execute`, { params: {} })
    ).json();
    expect(result.outcome.status, JSON.stringify(result)).toBe("success");
    const value = result.outcome.value;
    expect(value.invalidCreate).toBe(true);
    expect(value.invalidUpdate).toBe(true);
    expect(value.saved.views.map((view: { title: string }) => view.title)).toEqual(["Ready work", "All"]);
    expect(value.saved.defaultViewId).toBe(value.saved.views[0].id);
    if (resourceList) expect(value.saved.views[0].settings.showChildren).toBe(false);
    expect(value.saved.views[0].filter.rules).toEqual([
      { attributeId: "title", condition: "contains", value: "Ready" },
    ]);
    expect(value.outsideBoard).toBe("View does not belong to this board");
    expect(value.lastView).toBe(records ? "Cannot delete the last saved view." : "A board must keep at least one view");
    expect(value.other.views[0].title).toBe("All");
    const persisted = await (await request(`/boards/${owner}.view.tasks/views/query`)).json();
    expect({ views: persisted.items, defaultViewId: persisted.defaultViewId }).toEqual(value.remaining);
    expect(persisted.items).toHaveLength(1);
  });
}
