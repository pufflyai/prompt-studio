import { join } from "node:path";
import { legacyExtensionApi, recordsExtensionApi } from "pst-api-contracts/extension-host";
import { packExtension, packExtensionReleaseBundle } from "pst-extensions/distribution";
import type { startRegistryWireFixture } from "./registry-wire.fixture";

// Both releases run from the prebuilt archive. Neither source tree has an SDK installation.
export const publishConversionFixture = async (
  registry: Awaited<ReturnType<typeof startRegistryWireFixture>>,
  root: string,
  engine: "legacy" | "records",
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
    const {rows:[record]}=await records.query({kind:"setting",limit:1});
    if(!record) throw new Error("Missing converted setting");
    const {id,kind,value}=record;
    await records.commit({
      operationId:records.ids.create(),
      edits:[{id,kind,set:{"/value":value.value+1}}]
    });
    return {id,before:value.value,after:(await records.get(id)).value.value};`;
  const storage = engine === "legacy" ? {} : { kinds: { setting: { upgrade: { kv: true } } } };
  const runtime = `export default {
  storage:${JSON.stringify(storage)},commands:[{
     id:"counter",ref:{kind:"command",id:"counter"},title:"Counter",
     async run(ctx){${command}}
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
