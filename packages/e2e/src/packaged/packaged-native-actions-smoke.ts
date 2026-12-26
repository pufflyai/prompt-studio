import { expect } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@pstdio/sdk/client";
import { savedViewsKind } from "@pstdio/sdk/extensions";
import { recordsExtensionApi } from "pst-api-contracts/extension-host";

export const writeNativeActionsExtension = (root: string, publisher = "test") => {
  const source = join(root, "extension-sources", "native-actions");
  mkdirSync(source, { recursive: true });
  writeFileSync(
    join(source, "package.json"),
    JSON.stringify({
      name: "native-actions",
      publisher,
      version: "1.0.0",
      main: "./extension.ts",
      type: "module",
      engines: { pstdio: `^${recordsExtensionApi.apiVersion}` },
    }),
  );
  writeFileSync(
    join(source, "extension.ts"),
    `
const choices = {kind:"command",id:"choices"};
const run = {kind:"command",id:"run"};
const input = {value:{type:"select",options:{command:choices,valueField:"id",labelField:"name"}}};
export default {
  storage:${JSON.stringify({ kinds: { view: savedViewsKind } })},
  harnesses:[{id:"worker",ref:{kind:"harness",id:"worker"},label:"Research agent",capabilities:()=>[],
    detect:()=>({available:true}),
    getAuthentication:()=>({status:"signed_out",providers:[{id:"native",label:"Native",status:"signed_out",canLogout:false,methods:[{id:"oauth",label:"Browser",kind:"oauth"}]}]}),
    authenticate:async(_ctx,_input,channel)=>{await channel.emit({type:"browser",url:"https://example.test/sign-in",code:"TEST-1234"});const key=await channel.request({type:"input",title:"Code",secret:true});if(key!=="private-code")throw new Error("Invalid code");},
    start:()=>({done:Promise.resolve({status:"completed"}),stop(){}}),
    resume:()=>({done:Promise.resolve({status:"completed"}),stop(){}}),getMessages:()=>[],
    recoverMessages:(_ctx,input)=>({kind:"recovered",messages:input.nativeMessages})}],
  commands:[
    {id:"store",ref:{kind:"command",id:"store"},title:"Store",params:{},run:async(ctx)=>{await ctx.extensionFiles.writeText("draft.txt",${JSON.stringify(`Stored draft for ${publisher}`)});return await ctx.extensionFiles.readText("draft.txt");}},
    {id:"fail",ref:{kind:"command",id:"fail"},title:"Fail",params:{},run:()=>{throw new Error("Native action failed");}},
    {id:"choices",ref:choices,title:"Choices",params:{},run:()=>[{id:"one",name:"One"}]},
    {id:"run",ref:run,title:"Run",params:input,run:(_ctx:unknown,params:unknown)=>params},
  ],
  statusBarItems:[{id:"tools",ref:{kind:"status-bar-item",id:"tools"},view:{kind:"view",id:"tools"},slot:{id:"status-bar.center"}}],
  workspaceTypes:[{
    id:"machine",ref:{kind:"workspace-type",id:"machine"},label:"Agent machine",params:input,
    create:(_ctx,input)=>({
      state:"ready",executionKind:"remote",providerRef:{version:1,data:{value:input.params.value}},
      capabilities:{files:"none",diff:false,merge:false,rebase:false,archive:false,delete:false},
    }),
    resolve:(_ctx,input)=>({state:"ready",executionKind:"remote",providerRef:input.providerRef,
      capabilities:{files:"none",diff:false,merge:false,rebase:false,archive:false,delete:false}}),
  }],
  views:[{id:"history",ref:{kind:"view",id:"history"},title:"History",body:{kind:"tree",body:()=>[{id:"sessions",nodes:[],nextCursor:"older"}],page:(_ctx,input)=>({nodes:[{id:"older",label:input.cursor}]})}},...["dataTable","kanban","resourceList"].map(kind=>({id:kind.toLowerCase(),ref:{kind:"view",id:kind.toLowerCase()},title:kind,body:{kind,views:{kind:"view"},...(kind==="dataTable"?{columns:[{id:"approved",type:"boolean"}]}:{schemaRefreshEvents:[],...(kind==="kanban"?{onMove:(_ctx,input)=>input}:{}),attributes:[{id:"approved",label:"Approved",type:{kind:"boolean"},filterable:true}]}),query:()=>({rows:[kind==="dataTable"?{id:"one",values:{approved:false}}:{id:"one",title:"One",attributes:{approved:false}}]}),toolbarActions:[{id:"run",label:"Run",command:run,presentation:"primary",input}]}})),
    {id:"conversation",ref:{kind:"view",id:"conversation"},title:"Native conversation",body:{kind:"chat",draftKey:"compose",initial:{messages:[],values:{}},query:(ctx)=>({messages:[],notice:ctx.projectId}),onAction:(_ctx,input)=>({draft:{text:input.action.text,attachments:input.action.attachments,values:input.action.values}})}},
    {id:"agent",ref:{kind:"view",id:"agent"},title:"Research agent",body:{kind:"controls",query:()=>({params:[{id:"agent",name:"Model",type:"harness",defaultValue:{harnessId:"test.native-actions.harness.worker",model:"research",params:{effort:"high"}}}]}),onApply:(_ctx,input)=>input.values}},
    {id:"tools",ref:{kind:"view",id:"tools"},title:"Tools",body:{kind:"actionBar",orientation:"horizontal",query:(_ctx,input)=>({items:[
      {id:"run",label:"Run",selected:true,action:{kind:"command",target:{command:run,params:{value:input.renderer.resource?.id??"one"}}}},
      {id:"document",label:"Document",items:[{id:"fail",label:"Fail",disabled:true,action:{kind:"command",target:{command:{kind:"command",id:"fail"}}}}]}
    ]})}}
  ],
};
`,
  );
  return source;
};

export const expectPackagedNativeActions = async (input: {
  baseUrl: string;
  projectId: string;
  projectFolder: string;
  headers: Record<string, string>;
}) => {
  const root = `${input.baseUrl}/v1/projects/${input.projectId}/extensions`;
  const agents = await fetch(`${input.baseUrl}/v1/agents/query?projectId=${input.projectId}`, {
    headers: input.headers,
  });
  const agentBody = await agents.json();
  expect(agents.status, JSON.stringify(agentBody)).toBe(200);
  expect(agentBody.items).toContainEqual(
    expect.objectContaining({
      id: "test.native-actions.harness.worker",
      availability: { type: "INSTALLED" },
    }),
  );
  const token = (input.headers.authorization ?? input.headers.Authorization)?.replace(/^Bearer\s+/i, "");
  const client = createClient({ baseUrl: input.baseUrl, token });
  expect(
    await client.agents.authentication("test.native-actions.harness.worker", { projectId: input.projectId }),
  ).toMatchObject({ status: "signed_out" });
  const prompts: unknown[] = [];
  await client.agents.authenticate(
    "test.native-actions.harness.worker",
    { action: "login" },
    {
      projectId: input.projectId,
      onPrompt: (prompt) => {
        prompts.push(prompt);
      },
      onRequest: async () => "private-code",
    },
  );
  expect(prompts).toContainEqual({ type: "browser", url: "https://example.test/sign-in", code: "TEST-1234" });
  expect(JSON.stringify(prompts)).not.toContain("private-code");
  const metadata = await fetch(`${root}/ui`, { headers: input.headers });
  expect(metadata.status).toBe(200);
  const body = await metadata.json();
  expect(body.statusBarItems).toContainEqual(
    expect.objectContaining({
      id: "test.native-actions.status-bar-item.tools",
      slot: { id: "status-bar.center" },
    }),
  );
  const tools = body.views.find(
    (view: { extensionId: string; localId: string }) =>
      view.extensionId === "test.native-actions" && view.localId === "tools",
  );
  expect(tools.body.kind).toBe("actionBar");
  const toolQuery = await fetch(`${root}/commands/${tools.body.queryHandlerId}/execute`, {
    method: "POST",
    headers: { ...input.headers, "content-type": "application/json" },
    body: JSON.stringify({
      params: { renderer: { rendererId: tools.id, resource: { type: "note", id: "selected" } } },
    }),
  });
  expect(toolQuery.status).toBe(200);
  expect((await toolQuery.json()).outcome.value).toMatchObject({
    items: [
      { id: "run", selected: true, action: { target: { params: { value: "selected" } } } },
      { id: "document", items: [{ id: "fail", disabled: true }] },
    ],
  });
  const history = body.views.find(
    (entry: { extensionId: string; localId: string }) =>
      entry.extensionId === "test.native-actions" && entry.localId === "history",
  );
  expect(history.body.pageHandlerId).toBeDefined();
  const historyPage = await fetch(`${root}/commands/${history.body.pageHandlerId}/execute`, {
    method: "POST",
    headers: { ...input.headers, "content-type": "application/json" },
    body: JSON.stringify({
      params: { cursor: "older", parent: { kind: "section", id: "sessions" }, renderer: { rendererId: history.id } },
    }),
  });
  expect(historyPage.status).toBe(200);
  expect((await historyPage.json()).outcome.value).toEqual({ nodes: [{ id: "older", label: "older" }] });
  for (const kind of ["dataTable", "kanban", "resourceList"]) {
    const view = body.views.find(
      (entry: { extensionId: string; localId: string }) =>
        entry.extensionId === "test.native-actions" && entry.localId === kind.toLowerCase(),
    );
    expect(view, JSON.stringify(body.diagnostics)).toBeDefined();
    if (kind === "kanban") {
      expect(view.body.schemaRefreshEventIds).toEqual([]);
      const move = { rowId: "one", attributes: { approved: true }, order: {} };
      const response = await fetch(`${root}/commands/${view.body.moveHandlerId}/execute`, {
        method: "POST",
        headers: { ...input.headers, "content-type": "application/json" },
        body: JSON.stringify({ params: move }),
      });
      expect(response.status).toBe(200);
      expect((await response.json()).outcome.value).toMatchObject(move);
    }
    if (kind === "resourceList") {
      expect(view.body.kind).toBe("resourceList");
      expect(view.body.defaultSettings).toMatchObject({ viewMode: "list", rowGrouping: "none", showChildren: true });
    }
    const filter = { conjunction: "and", rules: [{ attributeId: "approved", condition: "is", value: false }] };
    const created = await fetch(`${input.baseUrl}/v1/projects/${input.projectId}/boards/${view.id}/views`, {
      method: "POST",
      headers: { ...input.headers, "content-type": "application/json" },
      body: JSON.stringify({ title: "Unapproved", filter }),
    });
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ filter });
    expect(view.body.toolbarActions[0]).toMatchObject({
      presentation: "primary",
      command: { id: "run", extensionId: "test.native-actions" },
      input: { value: { options: { command: { id: "choices", extensionId: "test.native-actions" } } } },
    });
  }
  const chat = body.views.find(
    (view: { localId: string; extensionId: string }) =>
      view.localId === "conversation" && view.extensionId === "test.native-actions",
  );
  expect(chat?.body).toMatchObject({ kind: "chat", draftKey: "compose", initial: { messages: [], values: {} } });
  const chatAction = await fetch(`${root}/commands/${chat.body.actionHandlerId}/execute`, {
    method: "POST",
    headers: { ...input.headers, "content-type": "application/json" },
    body: JSON.stringify({
      params: {
        draftKey: "compose",
        renderer: { rendererId: chat.id, projectId: input.projectId },
        action: { type: "submit", text: "Unsent work", attachments: [], values: {} },
      },
    }),
  });
  expect(chatAction.status).toBe(200);
  expect((await chatAction.json()).outcome.value).toEqual({
    draft: { text: "Unsent work", attachments: [], values: {} },
  });
  const execute = (command: string, params: unknown) =>
    fetch(`${root}/commands/test.native-actions.command.${command}/execute`, {
      method: "POST",
      headers: { ...input.headers, "content-type": "application/json" },
      body: JSON.stringify({ source: "cli", params }),
    });
  expect(await (await execute("store", {})).json()).toMatchObject({
    outcome: { ok: true, value: "Stored draft for test" },
  });
  const otherStore = await fetch(`${root}/commands/other.native-actions.command.store/execute`, {
    method: "POST",
    headers: { ...input.headers, "content-type": "application/json" },
    body: JSON.stringify({ source: "cli", params: {} }),
  });
  expect(await otherStore.json()).toMatchObject({ outcome: { ok: true, value: "Stored draft for other" } });
  expect(
    readFileSync(join(input.projectFolder, ".pstdio/extension-storage/test.native-actions/draft.txt"), "utf8"),
  ).toBe("Stored draft for test");
  expect(
    readFileSync(join(input.projectFolder, ".pstdio/extension-storage/other.native-actions/draft.txt"), "utf8"),
  ).toBe("Stored draft for other");
  const agentView = body.views.find(
    (entry: { extensionId: string; localId: string }) =>
      entry.extensionId === "test.native-actions" && entry.localId === "agent",
  );
  const agent = { harnessId: "test.native-actions.harness.worker", model: "research", params: { effort: "high" } };
  const renderer = { rendererId: agentView.id, projectId: input.projectId };
  const query = await fetch(`${root}/commands/${agentView.body.queryHandlerId}/execute`, {
    method: "POST",
    headers: { ...input.headers, "content-type": "application/json" },
    body: JSON.stringify({ params: { renderer }, source: "cli" }),
  });
  expect(await query.json()).toMatchObject({
    outcome: { ok: true, value: { params: [{ type: "harness", defaultValue: agent }] } },
  });
  const applied = await fetch(`${root}/commands/${agentView.body.applyHandlerId}/execute`, {
    method: "POST",
    headers: { ...input.headers, "content-type": "application/json" },
    body: JSON.stringify({ params: { renderer, values: { agent } }, source: "cli" }),
  });
  expect(await applied.json()).toMatchObject({ outcome: { ok: true, value: { agent } } });
  expect(await (await execute("fail", {})).json()).toMatchObject({
    outcome: { ok: false, status: "error", error: { message: "Native action failed" } },
  });
  expect(await (await execute("choices", {})).json()).toMatchObject({
    outcome: { status: "success", value: [{ id: "one", name: "One" }] },
  });
  expect(await (await execute("run", { value: "explicit" })).json()).toMatchObject({
    outcome: { status: "success", value: { value: "explicit" } },
  });
  const providers = await fetch(`${input.baseUrl}/v1/projects/${input.projectId}/workspace-providers/query`, {
    headers: input.headers,
  });
  expect(providers.status).toBe(200);
  expect((await providers.json()).items).toContainEqual(
    expect.objectContaining({
      id: "test.native-actions.workspace-type.machine",
      params: {
        value: expect.objectContaining({
          options: expect.objectContaining({
            command: { kind: "command", id: "choices", extensionId: "test.native-actions" },
          }),
        }),
      },
    }),
  );
  const created = await fetch(`${input.baseUrl}/v1/workspaces`, {
    method: "POST",
    headers: { ...input.headers, "content-type": "application/json" },
    body: JSON.stringify({
      project_id: input.projectId,
      provider_id: "test.native-actions.workspace-type.machine",
      params: { value: "one" },
    }),
  });
  expect(created.status).toBe(202);
  expect(await created.json()).toMatchObject({
    provider_state: "ready",
    provider_params_json: { value: "one" },
    provider_ref_json: { version: 1, data: { value: "one" } },
  });
};
