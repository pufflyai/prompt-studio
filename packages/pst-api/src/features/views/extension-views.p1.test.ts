import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
import { createTestApp } from "../../test-utils/create-test-app";
import { folderProjectInput } from "../../test-utils/folder-project-input";

let handle: Awaited<ReturnType<typeof createTestApp>>;
let root: string;
let priorHome: string | undefined;
let priorExtensions: string | undefined;

afterEach(async () => {
  await handle?.close();
  if (priorHome === undefined) delete process.env.PSTDIO_HOME;
  else process.env.PSTDIO_HOME = priorHome;
  if (priorExtensions === undefined) delete process.env.PSTDIO_DEFAULT_EXTENSIONS;
  else process.env.PSTDIO_DEFAULT_EXTENSIONS = priorExtensions;
  if (root) rmSync(root, { recursive: true, force: true });
});

const extensionIdentity = (kind: string) => {
  const legacy = kind === "kanban";
  const owner = legacy ? "pstdio.notes" : "test.views";
  const declaredOwner = legacy ? "pstdio.pstdio-notes" : owner;
  const name = legacy ? "pstdio-notes" : "views";
  return { owner, declaredOwner, name, legacy };
};

test.each([
  "collection",
  "collectionAlias",
  "kanban",
  "resourceList",
  "pagedResourceList",
  "pagedDataTable",
] as const)("%s extension commands manage the same saved views as the project API", async (kind) => {
  const collection = kind.startsWith("collection");
  const dataTable = kind === "pagedDataTable";
  const resourceList = kind !== "kanban" && !dataTable && !collection;
  const { owner, declaredOwner, name, legacy } = extensionIdentity(kind);
  const paged = kind.startsWith("paged");
  const listKind = resourceList ? "resourceList" : "kanban";
  const bodyKind = dataTable ? "dataTable" : listKind;
  root = mkdtempSync(join(tmpdir(), "extension-views-"));
  priorHome = process.env.PSTDIO_HOME;
  priorExtensions = process.env.PSTDIO_DEFAULT_EXTENSIONS;
  process.env.PSTDIO_HOME = join(root, "home");
  process.env.PSTDIO_DEFAULT_EXTENSIONS = "[]";
  const source = join(root, "views");
  mkdirSync(source);
  writeFileSync(
    join(source, "package.json"),
    JSON.stringify({
      name,
      publisher: legacy ? "pstdio" : "test",
      version: "1.0.0",
      main: "./extension.ts",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
    }),
  );
  writeFileSync(
    join(source, "extension.ts"),
    `
const board={kind:"${collection ? "collection" : "view"}",id:"tasks",extensionId:${JSON.stringify(declaredOwner)}};
const settings=${dataTable ? '{grouping:"none",rowNumbers:true,wrapRows:false,showStats:false,hiddenColumns:[],columnOrder:[]}' : `{viewMode:"${resourceList ? "list" : "board"}",columnGrouping:"none",rowGrouping:"none",displayProperties:[],${resourceList ? "showChildren:false" : ""}}`};
const filter={conjunction:"and",rules:[{attributeId:"title",condition:"contains",value:"Ready"}]};
export default {
 collections:${
   collection
     ? `["tasks","other"].map(id=>({
   id,ref:{kind:"collection",id},fields:{kind:"command",id:"fields"},query:{kind:"command",id:"query"},
   defaultQuery: {filter},
 }))`
     : "undefined"
 },
 views:${kind === "collection" ? "[]" : '["tasks","other"]'}.map(id=>({id,ref:{kind:"view",id},title:id,body:{kind:"${bodyKind}",${collection ? 'defaultViews:[{id:"all",title:"All"}],' : ""}${dataTable ? 'columns:[{id:"title",label:"Title",type:"string"}],' : ""}${paged ? 'queryMode:"paged",' : ""}query:(_ctx,{page})=>{${paged ? 'if(!page || page.limit < 1 || page.offset !== 0 || page.search !== "" || !Array.isArray(page.fields)) throw Error("Missing bounded schema request");' : ""}return {rows:[]${paged ? ',page:{revision:"empty",cursor:null,total:0,filteredTotal:0,groups:[]}' : ""}};}}})),
 commands:[${
   collection
     ? `{id:"fields",ref:{kind:"command",id:"fields"},title:"Fields",readOnly:true,params:{},run(_ctx,input){
    if (input.renderer || input.page) throw Error("Renderer context is not allowed");
    return {fields:[{id:"title",kind:"string",label:"Task title",filterable:true,sortable:true}]};
  }},{id:"query",ref:{kind:"command",id:"query"},title:"Query",readOnly:true,params:{},run(){throw Error("Unexpected data query")}},`
     : ""
 }
  {id:"exercise",ref:{kind:"command",id:"exercise"},title:"Exercise",mutating:true,params:{},async run(ctx){
   const initial=await ctx.views.list(board);
   if(board.kind==="collection" && !initial.views[0].filter.rules.length)throw Error("Missing default filter");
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
  handle = await createTestApp();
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
  const result = await (await request(`/extensions/commands/${owner}.command.exercise/execute`, { params: {} })).json();
  expect(result.outcome.status, JSON.stringify(result)).toBe("success");
  const value = result.outcome.value;
  expect(value.invalidCreate).toBe(true);
  expect(value.invalidUpdate).toBe(true);
  expect(value.saved.views.map((view: { title: string }) => view.title)).toEqual(["Ready work", "All"]);
  expect(value.saved.defaultViewId).toBe(value.saved.views[0].id);
  if (resourceList) expect(value.saved.views[0].settings.showChildren).toBe(false);
  expect(value.saved.views[0].filter.rules).toEqual([{ attributeId: "title", condition: "contains", value: "Ready" }]);
  expect(value.outsideBoard).toBe("View does not belong to this board");
  expect(value.lastView).toContain("at least one");
  expect(value.other.views[0].title).toBe("All");
  const persisted = await (await request(`/boards/${owner}.view.tasks/views`)).json();
  expect(persisted).toEqual(value.remaining);
  expect(persisted.views).toHaveLength(1);
  if (collection) {
    expect(await (await request(`/boards/${owner}.collection.tasks/views`)).json()).toEqual(persisted);
    const summary = await (await request(`/boards/${owner}.view.tasks`)).json();
    expect(summary.fields[0].label).toBe("Task title");
  }
});
