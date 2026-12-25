import {
  type CommandContext,
  defineCommand,
  defineExtension,
  definePage,
  defineView,
  packageAsset,
  workbenchModes,
} from "@pstdio/sdk/extensions";

// This fixture needs a project-scoped value that survives iframe and backend restarts on both hosts.
const name = "counter.txt";
const readCounter = async (files: CommandContext["storage"]["files"]) => {
  const file = (await files.list()).find((entry) => entry.name === name);
  const counter = file ? Number(new TextDecoder().decode(await files.getBytes(file.id))) : 0;
  return { file, counter };
};

const read = defineCommand({
  id: "read",
  title: "Read counter",
  readOnly: true,
  run: async (ctx) => ({ counter: (await readCounter(ctx.storage.files)).counter }),
});
const bump = defineCommand({
  id: "bump",
  title: "Increment counter",
  run: async (ctx) => {
    const files = ctx.storage.files;
    const { file, counter: previous } = await readCounter(files);
    const counter = previous + 1;
    const input = { name, data: new TextEncoder().encode(String(counter)) };
    if (file && "update" in files && typeof files.update === "function") await files.update(file.id, input);
    else {
      await files.put(input);
      if (file) await files.delete(file.id);
    }
    await ctx.events.emit({ kind: "event", id: "changed" }, {});
    return { counter };
  },
});
const view = defineView({
  id: "page",
  title: "Background webview",
  body: { kind: "webview", entry: packageAsset("./view.ts", import.meta.url), capabilities: ["commands.execute"] },
});
const page = definePage({
  id: "host",
  path: "host",
  title: "Background webview",
  mode: workbenchModes.project,
  main: { kind: "view", view: view.ref, cardinality: "one" },
  slots: [],
});
export default defineExtension({ commands: [read, bump], views: [view], pages: [page] });
