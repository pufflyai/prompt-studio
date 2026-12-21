import { join } from "node:path";
import { legacyExtensionApi, recordsExtensionApi } from "pst-api-contracts/extension-host";
import { packExtension, packExtensionReleaseBundle } from "pst-extensions/distribution";
import type { startRegistryWireFixture } from "./registry-wire.fixture";

// Both releases run from the prebuilt archive. Neither source tree has an SDK installation.
export const publishConversionFixture = async (
  registry: Awaited<ReturnType<typeof startRegistryWireFixture>>,
  root: string,
  engine: "legacy" | "records",
  kind: "setting" | "tally" = "setting",
) => {
  const mode = engine === "legacy" ? legacyExtensionApi : recordsExtensionApi;
  const version = engine === "legacy" ? "1.0.0" : "2.0.0";
  const source = join(root, "source", version);
  const manifest = {
    name: "notes",
    publisher: "pstdio",
    displayName: "Notes",
    version,
    main: "extension.ts",
    engines: { pstdio: `^${mode.apiVersion}` },
  };
  const command =
    engine === "legacy"
      ? 'await ctx.storage.set("counter",41);return await ctx.storage.get("counter");'
      : `const records=ctx.storage.records;
    const {rows}=await records.query({kind:"${kind}",limit:10});
    const record=rows.find(row=>JSON.parse(row.id)[3]==="counter");
    if(!record) throw new Error("Missing converted setting");
    const {id,kind,value}=record;
    await records.commit({
      operationId:records.ids.create(),
      edits:[{id,kind,set:{"/value":value.value+1}}]
    });
    return {id,before:value.value,after:(await records.get(id)).value.value};`;
  const storage = engine === "legacy" ? {} : { kinds: { [kind]: { upgrade: { kv: true } } } };
  const observe =
    engine === "legacy"
      ? 'return [await ctx.storage.get("counter")??null,await ctx.storage.get("offline")??null];'
      : `const {rows}=await ctx.storage.records.query({kind:"${kind}",limit:10});const values=new Map(rows.map(row=>[JSON.parse(row.id)[3],row.value.value]));return [values.get("counter")??null,values.get("offline")??null];`;
  const offline =
    engine === "legacy"
      ? 'await ctx.storage.set("offline",99);return await ctx.storage.get("offline");'
      : 'throw new Error("Only on the old host");';
  const runtime = `export default {
  harnesses:[{
    id:"worker",ref:{kind:"harness",id:"worker"},label:"Worker",capabilities:()=>[],
    start(_ctx,input){
      input.events.push({op:"add",path:"/messages/"+input.events.getMessages().length,
        value:{id:crypto.randomUUID(),role:"assistant",parts:[{type:"text",text:"Reply from "+input.prompt}]}});
      return {agentSessionId:crypto.randomUUID(),done:Promise.resolve({status:"completed"}),stop(){}};
    },
    resume(){throw new Error("The completed turn cannot resume");},
    getMessages:()=>[],
    recoverMessages(_ctx,input){return {kind:"recovered",messages:input.knownMessages};}
  }],
  storage:${JSON.stringify(storage)},commands:[{
     id:"counter",ref:{kind:"command",id:"counter"},title:"Counter",
     async run(ctx){${command}}
  },{
     id:"offline",ref:{kind:"command",id:"offline"},title:"Offline",
     async run(ctx){${offline}}
  },{
     id:"observe",ref:{kind:"command",id:"observe"},title:"Observe",
     async run(ctx){${observe}}
  }]
 };`;
  await Bun.write(join(source, "package.json"), JSON.stringify(manifest));
  await Bun.write(join(source, "extension.ts"), runtime);
  const packed = await packExtension(source);
  const path = join(root, packed.filename);
  await Bun.write(path, packed.bytes);
  await registry.publishPackage(path);
  const bundle = await packExtensionReleaseBundle(
    { extensionId: packed.manifest.id, version, sourceSha256: packed.sha256, webviews: [] },
    { "runtime.mjs": new TextEncoder().encode(runtime) },
    mode,
  );
  await registry.publishBundle(version, bundle.bytes);
};
