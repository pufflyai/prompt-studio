import { expect } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { savedViewsKind } from "@pstdio/sdk/extensions";
import { folderProjectInput } from "../../test-utils/folder-project-input";
import { testWithProjectFixture } from "../../test-utils/test-project-home";

const boardId = "test.boards.view.tasks";
const settings = { viewMode: "board", columnGrouping: "state", rowGrouping: "none", displayProperties: ["state"] };
const stateIs = (...value: string[]) => ({
  conjunction: "and",
  rules: [{ attributeId: "state", condition: "is-any-of", value }],
});
const testCase = testWithProjectFixture(async (handle, root) => {
  const records = handle.deps.extensionApiMode.storage === "records";
  const storage = JSON.stringify(records ? { kinds: { view: savedViewsKind } } : undefined);
  const source = join(root, "boards");
  mkdirSync(source);
  writeFileSync(
    join(source, "package.json"),
    JSON.stringify({
      name: "boards",
      publisher: "test",
      version: "1.0.0",
      main: "./extension.ts",
      engines: { pstdio: `^${handle.deps.extensionApiMode.apiVersion}` },
    }),
  );
  writeFileSync(
    join(source, "extension.ts"),
    `
let values=[{value:"todo",label:"To do"},{value:"gone",label:"Gone"}], fail=false, inbox=[{id:"a",values:{title:"Mail",score:5}}];
const settings={viewMode:"board",columnGrouping:"state",rowGrouping:"none",displayProperties:["state"]};
const filter={conjunction:"and",rules:[]};
const extension = {
commands:[{id:"remove",ref:{kind:"command",id:"remove"},title:"Remove",params:{},run:()=>{values=values.slice(0,1);return null;}},{id:"fail",ref:{kind:"command",id:"fail"},title:"Fail",params:{},run:()=>{fail=true;return null;}},{id:"empty",ref:{kind:"command",id:"empty"},title:"Empty",params:{},run:()=>{inbox=[];return null;}}],
views:[{id:"fields",ref:{kind:"view",id:"fields"},title:"Fields",body:{kind:"kanban",supportsFieldsOnly:true,query:(_,input)=>{if(!input.fieldsOnly)throw Error("Unexpected row request");if(fail)return {rows:[]};return {rows:[],attributes:[{id:"state",label:"State",type:{kind:"enum",options:values},filterable:true}]};}}},{id:"explicit",ref:{kind:"view",id:"explicit"},title:"Explicit",body:{kind:"kanban",defaultActiveViewId:"second",defaultViews:[{id:"first",title:"First",settings,filter,sorts:[]},{id:"second",title:"Second",settings,filter,sorts:[]}],query:()=>({rows:[]})}},{id:"other",ref:{kind:"view",id:"other"},title:"Other",body:{kind:"kanban",query:()=>{throw Error("Other unavailable")}}},{id:"tasks",ref:{kind:"view",id:"tasks"},title:"Tasks",body:{kind:"kanban",defaultSettings:settings,defaultViews:[{id:"all",title:"All",settings,filter,sorts:[]}],query:(_,input)=>{if("fieldsOnly" in input)throw Error("Unexpected option on legacy board");if(fail)throw Error("Unavailable");return {rows:[],attributes:[{id:"state",label:"State",type:{kind:"enum",options:values},filterable:true,groupable:true,displayable:true,sortable:true}]};}}},{id:"scores",ref:{kind:"view",id:"scores"},title:"Scores",body:{kind:"dataTable",columns:[{id:"name",label:"Name"},{id:"status",label:"Status",groupable:true,filterable:false},{id:"score",label:"Score"},{id:"updated",label:"Updated",renderer:{type:"date"}}],defaultSorts:[{attributeId:"score",direction:"desc"}],query:()=>({rows:[{id:"a",values:{name:"Chat",status:"open",score:80,updated:"2026-10-01"}},{id:"b",values:{name:"Docs",status:null,score:40,updated:"2026-10-02"}}]})}},{id:"inbox",ref:{kind:"view",id:"inbox"},title:"Inbox",body:{kind:"dataTable",query:()=>({rows:inbox})}}]
};
extension.views.push({id:"badges",ref:{kind:"view",id:"badges"},title:"Badges",body:{kind:"kanban",defaultSettings:{...settings,displayProperties:["badge"]},query:()=>({rows:[],attributes:[{id:"badge",label:"Badge",type:{kind:"enum",options:[{value:"mention",label:"Mention"}]}},{id:"private",label:"Private",type:{kind:"string"},displayable:false}]})}});
if (${records}) {
  extension.storage = ${storage};
  for (const view of extension.views) view.body.views = {kind:"view"};
}
export default extension;
`,
  );

  const created = await handle.app.request("/v1/projects", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(folderProjectInput({ name: "Boards" })),
  });
  const projectId = (await created.json()).id;
  const request = (path: string, method = "GET", body?: unknown) =>
    handle.app.request(`/v1/projects/${projectId}${path}`, {
      method,
      headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const command = (name: string) =>
    request(`/extensions/commands/test.boards.command.${name}/execute`, "POST", { params: {} });

  const enabled = await request("/extensions/installed/boards/enable", "POST", {
    displayName: "Boards",
    extensionId: "test.boards",
    manifest: { id: "test.boards", name: "boards" },
    name: "boards",
    sourceHash: null,
    sourceKind: "local_path",
    sourcePath: source,
    sourceRef: null,
    version: null,
  });
  expect(enabled.status).toBe(200);
  const { instanceId } = await enabled.json();
  const removeBoards = async () => {
    writeFileSync(
      join(source, "extension.ts"),
      records ? `export default {storage:${storage}};` : "export default {};",
    );
    const response = await request(`/extensions/${instanceId}/reload`, "POST");
    expect(response.status).toBe(200);
  };
  return { handle, records, request, command, removeBoards };
});
testCase("keeps the project default above the extension's initial active view", async ({ request }) => {
  const path = "/boards/test.boards.view.explicit/views";
  const initial = await (await request(`${path}/query`)).json();
  const first = initial.items.find((view: { title: string }) => view.title === "First");
  expect(initial.items.find((view: { id: string }) => view.id === initial.defaultViewId).title).toBe("Second");
  expect((await request(`${path}/default`, "PUT", { viewId: first.id })).status).toBe(200);
  expect(await (await request(`${path}/query`)).json()).toMatchObject({ defaultViewId: first.id });
});

testCase("requests fresh fields from an opted-in board without requesting rows", async ({ request, command }) => {
  const path = "/boards/test.boards.view.fields";
  const read = async () => {
    const response = await request(path);
    expect(response.status).toBe(200);
    const { fields } = await response.json();
    return fields.find((field: { id: string }) => field.id === "state").options;
  };
  expect(await read()).toMatchObject([{ value: "todo" }, { value: "gone" }]);
  await command("remove");
  expect(await read()).toMatchObject([{ value: "todo" }]);
});

testCase("preserves saved filters if a fields-only response omits its attributes", async ({ request, command }) => {
  const path = "/boards/test.boards.view.fields/views";
  const response = await request(path, "POST", { title: "Keep", filter: stateIs("gone") });
  expect(response.status).toBe(201);
  const created = await response.json();
  await command("fail");
  const { items: views } = await (await request(`${path}/query`)).json();
  expect(views.find((view: { id: string }) => view.id === created.id).filter).toEqual(stateIs("gone"));
});

testCase("exposes runtime fields and shares create/default/order/delete", async ({ request }) => {
  const boards = await request(`/boards/${boardId}`);
  expect(boards.status).toBe(200);
  expect(await boards.json()).toMatchObject({
    id: boardId,
    kind: "kanban",
    fields: [
      { id: "title", kind: "string" },
      { id: "state", options: [{ value: "todo" }, { value: "gone" }] },
    ],
  });
  expect((await request("/boards/query")).status).toBe(503);
  const initial = (await (await request(`/boards/${boardId}/views/query`)).json()).items[0];
  const invalid = await request(`/boards/${boardId}/views`, "POST", { title: "Invalid", filter: stateIs("bad") });
  expect(invalid.status).toBe(400);
  expect(await invalid.text()).toContain("todo");
  const response = await request(`/boards/${boardId}/views`, "POST", {
    title: "Todo",
    copyFrom: initial.id,
    filter: stateIs("todo"),
    sorts: [{ attributeId: "title", direction: "asc" }],
  });
  expect(response.status).toBe(201);
  const view = await response.json();
  expect(view).toMatchObject({
    settings,
    filter: stateIs("todo"),
    sorts: [{ attributeId: "title", direction: "asc" }],
  });
  expect(
    (await (await request(`/boards/${boardId}/views/default`, "PUT", { viewId: view.id })).json()).defaultViewId,
  ).toBe(view.id);
  expect((await request(`/boards/${boardId}/views/order`, "PUT", { viewIds: [] })).status).toBe(400);
  expect((await request(`/board-views/${view.id}`, "DELETE")).status).toBe(200);
  expect((await (await request(`/boards/${boardId}/views/query`)).json()).defaultViewId).toBe(initial.id);
});

testCase("initial views can be renamed edited and deleted while one view remains", async ({ request }) => {
  const path = `/boards/${boardId}/views`;
  const initial = (await (await request(`${path}/query`)).json()).items[0];
  expect(initial.builtIn).toBe(false);
  const updated = await request(`/board-views/${initial.id}`, "PATCH", { title: "My tasks", filter: stateIs("todo") });
  expect(updated.status).toBe(200);
  expect(await updated.json()).toMatchObject({ title: "My tasks", filter: stateIs("todo") });
  expect((await request(`/board-views/${initial.id}`, "DELETE")).status).toBe(409);
  const second = await (await request(path, "POST", { title: "Second" })).json();
  expect((await request(`/board-views/${initial.id}`, "DELETE")).status).toBe(200);
  const current = await (await request(`${path}/query`)).json();
  expect(current.items.map((view: { id: string }) => view.id)).toEqual([second.id]);
  expect(current.defaultViewId).toBe(second.id);
  expect((await request(`/board-views/${second.id}`, "DELETE")).status).toBe(409);
  expect((await (await request(`${path}/query`)).json()).items).toHaveLength(1);
});

testCase("starting views retain displayed attributes unless display is explicitly disabled", async ({ request }) => {
  const path = "/boards/test.boards.view.badges/views";
  const initial = (await (await request(`${path}/query`)).json()).items[0];
  expect(initial.settings.displayProperties).toEqual(["badge"]);
  const saved = await request(`/board-views/${initial.id}`, "PATCH", {
    settings: { displayProperties: ["badge"] },
  });
  expect(saved.status).toBe(200);
  expect((await (await request(`${path}/query`)).json()).items[0].settings.displayProperties).toEqual(["badge"]);
  expect(
    (
      await request(`/board-views/${initial.id}`, "PATCH", {
        settings: { displayProperties: ["private"] },
      })
    ).status,
  ).toBe(400);
});

testCase("orphaned views can be fully removed after their board disappears", async ({ request, removeBoards }) => {
  const { items: views } = await (await request(`/boards/${boardId}/views/query`)).json();
  expect(views.length).toBeGreaterThan(0);
  await removeBoards();
  const orphan = views[0];
  expect((await (await request("/board-views/query?orphaned=true")).json()).items).toContainEqual(
    expect.objectContaining({ id: orphan.id }),
  );
  for (const item of views) expect((await request(`/board-views/${item.id}`, "DELETE")).status).toBe(200);
  expect((await (await request("/board-views/query?orphaned=true")).json()).items).toEqual([]);
});

testCase("retains saved rules when the board query fails", async ({ request, command }) => {
  const first = await (
    await request(`/boards/${boardId}/views`, "POST", { title: "Gone", filter: stateIs("gone") })
  ).json();
  await command("fail");
  const failed = await (await request(`/boards/${boardId}/views/query`)).json();
  expect(failed.items.find((view: { id: string }) => view.id === first.id).filter).toEqual(stateIs("gone"));
});

testCase("read-time cleanup persists removed options", async ({ request, command }) => {
  const created = await (
    await request(`/boards/${boardId}/views`, "POST", { title: "Gone", filter: stateIs("todo", "gone") })
  ).json();
  await command("remove");
  const result = await (await request(`/boards/${boardId}/views/query`)).json();
  expect(result.items.find((view: { id: string }) => view.id === created.id).filter).toEqual(stateIs("todo"));
});

testCase("returns not found for a missing project", async ({ handle }) => {
  expect((await handle.app.request("/v1/projects/missing/boards/query")).status).toBe(404);
});

testCase("single reads clean stale options before a title edit", async ({ request, command }) => {
  const created = await (
    await request(`/boards/${boardId}/views`, "POST", { title: "Gone", filter: stateIs("todo", "gone") })
  ).json();
  await command("remove");
  const current = await (await request(`/board-views/${created.id}`)).json();
  expect(current.filter).toEqual(stateIs("todo"));
  expect((await request(`/board-views/${created.id}`, "PATCH", { title: "Renamed" })).status).toBe(200);
});

testCase("data table views resolve fields from columns and save shared views", async ({ request, records }) => {
  const tableId = "test.boards.view.scores";
  expect(await (await request(`/boards/${tableId}`)).json()).toMatchObject({
    kind: "dataTable",
    fields: [
      { id: "name", kind: "string", groupable: false },
      { id: "status", kind: "string", groupable: true, filterable: false },
      {
        id: "score",
        kind: "number",
        conditions: ["is", "is-not", "gt", "gte", "lt", "lte", "is-empty", "is-not-empty"],
      },
      { id: "updated", kind: "date" },
    ],
  });
  expect(
    (
      await request(`/boards/${tableId}/views`, "POST", {
        title: "Status",
        filter: { conjunction: "and", rules: [{ attributeId: "status", condition: "is", value: "open" }] },
      })
    ).status,
  ).toBe(400);
  const builtIns = await (await request(`/boards/${tableId}/views/query`)).json();
  expect(builtIns.items).toMatchObject([
    { id: expect.any(String), builtIn: false, settings: { grouping: "none" }, sorts: [{ attributeId: "score" }] },
  ]);
  const score = (condition: string, value: unknown) => ({
    conjunction: "and",
    rules: [{ attributeId: "score", condition, value }],
  });
  const refused = await request(`/boards/${tableId}/views`, "POST", { title: "Bad", filter: score("contains", "7") });
  expect(refused.status).toBe(400);
  expect(await refused.text()).toContain("is, is-not, gt, gte, lt, lte, is-empty, is-not-empty");
  const created = await request(`/boards/${tableId}/views`, "POST", {
    title: "High score",
    filter: score("gte", 70),
    settings: { grouping: "status", rowNumbers: false },
  });
  expect(created.status).toBe(201);
  const view = await created.json();
  expect(view).toMatchObject({
    settings: { grouping: "status", rowNumbers: false, wrapRows: false },
    filter: score("gte", 70),
    sorts: [{ attributeId: "score", direction: "desc" }],
  });
  const listed = await (await request(`/boards/${tableId}/views/query`)).json();
  expect(listed.items.map((saved: { id: string }) => saved.id)).toEqual([builtIns.items[0].id, view.id]);
  const wrongKind = await request(`/board-views/${view.id}`, "PATCH", { settings: { viewMode: "list" } });
  expect(wrongKind.status).toBe(400);
  const { error } = await wrongKind.json();
  expect(error).toContain(records ? 'Unrecognized key: "viewMode"' : "do not fit a data table view");
  expect(await (await request(`/boards/${tableId}/views/query`)).json()).toEqual(listed);
});

testCase("a table that cannot describe its columns keeps its saved views", async ({ request, command }) => {
  const tableId = "test.boards.view.inbox";
  const filter = { conjunction: "and", rules: [{ attributeId: "score", condition: "gte", value: 1 }] };
  const created = await request(`/boards/${tableId}/views`, "POST", { title: "Scored", filter });
  expect(created.status).toBe(201);
  const view = await created.json();
  await command("empty");
  const listed = await (await request(`/boards/${tableId}/views/query`)).json();
  expect(listed.items.find((saved: { id: string }) => saved.id === view.id)).toMatchObject({ filter });
});

testCase("date-rendered table filters can be saved and reopened", async ({ request }) => {
  const path = "/boards/test.boards.view.scores/views";
  const filter = { conjunction: "and", rules: [{ attributeId: "updated", condition: "is-before", value: "today" }] };
  const response = await request(path, "POST", { title: "Earlier", filter });
  expect(response.status).toBe(201);
  const view = await response.json();
  const saved = await (await request(`/board-views/${view.id}`)).json();
  expect(saved.filter).toEqual(filter);
});

testCase("exact scalar lists stay flat through edits and saved-view reads", async ({ request }) => {
  const path = "/boards/test.boards.view.scores/views";
  const filter = {
    conjunction: "and",
    rules: [
      { attributeId: "name", condition: "is-any-of", value: ["Chat", "Docs"] },
      { attributeId: "score", condition: "is-any-of", value: ["80", "40"] },
      { attributeId: "updated", condition: "is-any-of", value: ["2026-10-01", "2026-10-02"] },
    ],
  };
  const response = await request(path, "POST", { title: "Selected values", filter });
  expect(response.status).toBe(201);
  const view = await response.json();
  expect(view.filter).toEqual(filter);
  const edited = await request(`/board-views/${view.id}`, "PATCH", { title: "Renamed", filter });
  expect(edited.status).toBe(200);
  expect((await (await request(`/board-views/${view.id}`)).json()).filter).toEqual(filter);
});

testCase("advanced groups survive saved-view creation, edits, and field cleanup", async ({ request, command }) => {
  const filter = {
    conjunction: "and",
    rules: [{ attributeId: "title", condition: "contains", value: "task" }],
    groups: [
      {
        conjunction: "or",
        rules: [
          { attributeId: "state", condition: "is-any-of", value: ["todo", "gone"] },
          { attributeId: "title", condition: "contains", value: "urgent" },
        ],
      },
    ],
  };
  const response = await request(`/boards/${boardId}/views`, "POST", { title: "Advanced", filter });
  expect(response.status).toBe(201);
  const view = await response.json();
  expect(view.filter).toEqual(filter);
  expect((await request(`/board-views/${view.id}`, "PATCH", { title: "Renamed" })).status).toBe(200);
  expect((await (await request(`/board-views/${view.id}`)).json()).filter).toEqual(filter);
  await command("remove");
  const saved = await (await request(`/board-views/${view.id}`)).json();
  expect(saved.filter.groups[0].rules[0].value).toEqual(["todo"]);
  const invalid = structuredClone(filter);
  invalid.groups[0]!.rules[0]!.attributeId = "missing";
  expect((await request(`/board-views/${view.id}`, "PATCH", { filter: invalid })).status).toBe(400);
});
