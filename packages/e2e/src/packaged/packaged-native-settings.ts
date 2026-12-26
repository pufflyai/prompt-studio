import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { recordsExtensionApi } from "pst-api-contracts/extension-host";

interface NativeSettingsInput {
  baseUrl: string;
  projectId: string;
  root: string;
  headers: Record<string, string>;
}

export async function verifyPackagedNativeSettings(page: Page, input: NativeSettingsInput) {
  const { baseUrl, projectId, root, headers } = input;
  const source = join(root, "native-settings");
  mkdirSync(source);
  writeFileSync(
    join(source, "package.json"),
    JSON.stringify({
      name: "native-settings",
      displayName: "Native settings",
      publisher: "test",
      version: "1.0.0",
      main: "./extension.ts",
      engines: { pstdio: `^${recordsExtensionApi.apiVersion}` },
    }),
  );
  writeFileSync(
    join(source, "extension.ts"),
    `const get=async(ctx,id)=>(await ctx.storage.records.get(id))?.value.data;
    const set=(ctx,id,data)=>ctx.storage.records.commit({operationId:ctx.storage.records.ids.create(),edits:[{id,kind:"setting",replace:{data}}]});
    export default {storage:{kinds:{setting:{}}},
    views:[{id:"settings",ref:{kind:"view",id:"settings"},title:"Native settings",body:{kind:"controls",
      async query(ctx){return {groups:[{id:"settings",title:"Native settings",params:[
        {id:"status",type:"selection",name:"Status",defaultValue:"todo",searchable:true,options:[{id:"todo",name:"Todo",icon:"status-todo",color:"purple"},{id:"done",name:"Done",icon:"status-done",color:"green"}]},
        ...Array.from({length:12},(_,index)=>({id:"detail-"+index,type:"text",name:"Detail "+index,defaultValue:"",singleLine:true}))
      ]}],values:await get(ctx,"values")??{}}},
      async onApply(ctx,input){if(input.values["detail-0"]==="invalid")throw new Error("Choose valid details");await set(ctx,"values",input.values)}
    }},{id:"instant",ref:{kind:"view",id:"instant"},title:"Immediate choices",body:{kind:"controls",
      async query(ctx){return {params:["first","second"].map(id=>({id,type:"text",name:id==="first"?"First choice":"Second choice",defaultValue:"",singleLine:true})),values:await get(ctx,"instant-values")??{}}},
      async onValueChange(ctx,input){
        const {records}=ctx.storage;
        const claim=await records.commit({operationId:records.ids.create(),localGuards:[{id:"instant",at:null}],edits:[{id:"instant",kind:"setting",replace:{busy:true}}]});
        if(claim.state==="refused")throw new Error("A settings write is already running");
        try{while(!await get(ctx,"release-write"))await Bun.sleep(20);await set(ctx,"instant-values",input.values)}finally{await records.commit({operationId:records.ids.create(),edits:[{id:"instant",kind:"setting",delete:true}]})}
      }
    }}],
    commands:[{id:"read-instant-values",ref:{kind:"command",id:"read-instant-values"},title:"Read instant values",async run(ctx){return {values:await get(ctx,"instant-values"),busy:!!await ctx.storage.records.get("instant")}}},
      {id:"release-write",ref:{kind:"command",id:"release-write"},title:"Release write",run:ctx=>set(ctx,"release-write",true)}],
    settingsPanels:["settings","instant"].map(id=>({id,ref:{kind:"settings-panel",id},view:{kind:"view",id},slot:{extensionId:"pstdio",kind:"settings-panel",id:"extension.settings"}}))
  };`,
  );
  const response = await fetch(`${baseUrl}/v1/projects/${projectId}/extensions/installed/native-settings/enable`, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({
      displayName: "Native settings",
      extensionId: "test.native-settings",
      manifest: { id: "test.native-settings", name: "native-settings" },
      name: "native-settings",
      sourceKind: "local_path",
      sourcePath: source,
    }),
  });
  expect(response.status).toBe(200);
  // Open the project with its fixture already enabled. Reloading during the
  // initial dashboard navigation can abort the new document in WebKit.
  await page.goto(`${baseUrl}/projects/${projectId}`);
  await page.getByRole("option", { name: "Extensions", exact: true }).click();
  const entry = page.getByTestId("extension-entry").filter({ has: page.getByText("Native settings", { exact: true }) });
  await expect(entry).toBeVisible();
  await entry.click();
  const configure = page.getByRole("button", { name: "Configure", exact: true });
  await configure.click();
  const dialog = page.getByRole("dialog");
  const immediate = dialog.getByRole("option", { name: "Immediate choices", exact: true });
  const detail = dialog.getByRole("textbox", { name: "Detail 0", exact: true });
  await detail.fill("invalid");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Choose valid details" })).toBeVisible();
  await expect(detail).toHaveValue("invalid");
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(detail).toHaveValue("");
  await detail.fill("Native controls persist their values");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(detail).toHaveValue("Native controls persist their values");
  await expect(page.getByRole("button", { name: "Status Todo", exact: true })).toBeVisible();
  const scrolls = await detail.evaluate((field) => {
    let count = 0;
    for (
      let parent = field.parentElement;
      parent && parent.getAttribute("role") !== "dialog";
      parent = parent.parentElement
    ) {
      if (parent.scrollHeight > parent.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(parent).overflowY))
        count++;
    }
    return count;
  });
  expect(scrolls).toBe(1);
  await dialog.getByRole("button", { name: /^Close / }).click();
  await configure.click();
  await expect(detail).toHaveValue("Native controls persist their values");
  await immediate.click();
  const first = page.getByRole("textbox", { name: "First choice", exact: true });
  const second = page.getByRole("textbox", { name: "Second choice", exact: true });
  const execute = async (command: string) => {
    const saved = await fetch(
      `${baseUrl}/v1/projects/${projectId}/extensions/commands/test.native-settings.command.${command}/execute`,
      {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ params: {} }),
      },
    );
    const body = (await saved.json()) as { outcome: { value: { values: unknown; busy: boolean } } };
    return body.outcome.value;
  };
  await first.fill("First saved choice");
  await expect.poll(async () => (await execute("read-instant-values")).busy).toBe(true);
  await second.fill("Second saved choice");
  await first.focus();
  await execute("release-write");
  await expect
    .poll(async () => (await execute("read-instant-values")).values)
    .toEqual({ first: "First saved choice", second: "Second saved choice" });
  await dialog.getByRole("button", { name: /^Close / }).click();
  await configure.click();
  await immediate.click();
  await expect(first).toHaveValue("First saved choice");
  await expect(second).toHaveValue("Second saved choice");
  await dialog.getByRole("button", { name: /^Close / }).click();
}
