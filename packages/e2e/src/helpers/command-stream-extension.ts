import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
import { installBuiltSdk } from "./installed-sdk";

/** Real SDK and extension modules exercise both the packaged and browser paths. */
export const writeCommandStreamExtension = (root: string) => {
  const source = join(root, "extensions", "stream-fixture");
  mkdirSync(source, { recursive: true });
  writeFileSync(
    join(source, "package.json"),
    JSON.stringify({
      name: "stream-fixture",
      publisher: "test",
      version: "1.0.0",
      type: "module",
      main: "./extension.tsx",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
    }),
  );
  writeFileSync(
    join(source, "extension.tsx"),
    `
import { defineCommand, defineExtension, definePage, defineView, packageAsset, streamOf, workbenchModes } from "@pstdio/sdk/extensions";
import { File } from "@pstdio/sdk/extensions/components";
let active = 0;
let cancelled = 0;
const wait = async (ctx) => {
  active++;
  try { await new Promise(resolve => { if (ctx.signal.aborted) resolve(); else ctx.signal.addEventListener("abort", resolve, { once: true }); }); }
  finally { active--; cancelled++; }
};
const tail = defineCommand({ id: "tail", title: "Tail", cli: true, stream: streamOf(), async run(ctx) {
  await ctx.stream.write({ line: "ready" }); await wait(ctx); return "stopped";
} });
const progress = defineCommand({ id: "progress", title: "Progress", cli: true, stream: streamOf(), async run(ctx) {
  for (let i=1; i<=3; i++) await ctx.stream.write({ done: i, total: 3 }); return { total: 3 };
} });
const reject = defineCommand({ id: "reject", title: "Reject", cli: true, stream: streamOf(), run: () => "unreachable" });
const guard = { id: "guard", ref: { kind: "middleware", id: "guard" }, command: reject.ref, run: ctx => ctx.commands.reject({
  code: "stale_revision", reason: "Changed", data: { expectedRevision: 1, actualRevision: 2 }, cause: { source: "storage" },
  notices: [{ type: "warning", message: "Reload" }], diagnostics: [{ code: "conflict", message: "Changed", severity: "warning" }]
}) };
const plain = defineCommand({ id: "plain", title: "Plain", run: wait });
const resources = defineCommand({id:"resolve-resources",title:"Resolve resources",run:(_ctx,input)=>input.resources.map(resource=>({resource}))});
const state = defineCommand({ id: "state", title: "State", run: () => ({ active, cancelled }) });
const view = defineView({ id: "live", title: "Stream fixture", body: { kind: "webview", entry: packageAsset("./view.ts", import.meta.url), capabilities: ["commands.stream", "commands.execute"] } });
const page = definePage({ id: "live", title: "Live", path: "live", mode: workbenchModes.project, main: { kind: "view", view: view.ref, cardinality: "one" }, slots: [] });
const discussionView = defineView({id:"discussion",title:"Discussion",body:{kind:"composed",render:()=><File load={()=>({fileName:"discussion.md",mimeType:"text/markdown",content:"# Resource discussion",editable:false})}/>}});
const discussionPage = definePage({id:"discussion",title:"Discussion",path:"discussion",mode:workbenchModes.project,parent:page.ref,resource:{kinds:[{kind:"resource-kind",id:"item"}]},main:{kind:"view",view:discussionView.ref,cardinality:"one"},slots:[]});
export default defineExtension({ resourceKinds:[{id:"item",ref:{kind:"resource-kind",id:"item"},activity:{comments:true},resolveMany:resources.ref}], commands: [tail, progress, reject, plain, state, resources], middlewares: [guard], views: [view,discussionView], pages: [page,discussionPage] });
`,
  );
  writeFileSync(
    join(source, "view.ts"),
    `
import { createWebviewClient, defineExtensionView, getCommandValue } from "@pstdio/sdk/extensions";
export default defineExtensionView({ render({ mount, host }) {
  const client = createWebviewClient(host);
  mount.innerHTML = '<button id="start">Start streams</button><button id="stop">Stop streams</button><button id="plain">Plain command</button><button id="progress">Progress</button><button id="reject">Reject</button><output id="state">Idle</output>';
  const output = mount.querySelector('output');
  let streams = [];
  mount.querySelector('#start').onclick = () => {
    let count = 0;
    streams = Array.from({ length: 10 }, () => client.streams.tail());
    for (const stream of streams) {
      void (async () => { for await (const line of stream) { output.textContent = 'Live ' + (++count); } })();
    }
  };
  mount.querySelector('#stop').onclick = async () => { await Promise.all(streams.map(stream => stream.cancel())); output.textContent = 'Stopped'; };
  mount.querySelector('#plain').onclick = () => { output.textContent = 'Plain started'; void client.commands.plain().catch(() => {}); };
  mount.querySelector('#reject').onclick = async () => {
    const stream = client.streams.reject();
    for await (const chunk of stream) {}
    output.textContent = JSON.stringify(await stream.outcome);
  };
  mount.querySelector('#progress').onclick = async () => {
    const stream = client.streams.progress(); const chunks = [];
    for await (const chunk of stream) chunks.push(chunk.done);
    output.textContent = JSON.stringify({ chunks, result: getCommandValue(await stream.outcome) });
  };
} });
`,
  );
  installBuiltSdk(source);
  return source;
};
