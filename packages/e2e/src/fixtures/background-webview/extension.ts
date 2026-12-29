import {
  defineCommand,
  defineExtension,
  defineView,
  type PageContribution,
  packageAsset,
  workbenchModes,
} from "@pstdio/sdk/extensions";

// This fixture uses a published SDK. Its page has the format that such extensions declare.
const definePage = (page: Omit<PageContribution, "ref" | "panels">) => ({
  ...page,
  ref: { kind: "page" as const, id: page.id },
  panels: {},
});

const read = defineCommand({
  id: "read",
  title: "Read counter",
  readOnly: true,
  run: async (ctx) => ({ counter: (await ctx.storage.get<number>("counter")) ?? 0 }),
});
const bump = defineCommand({
  id: "bump",
  title: "Increment counter",
  run: async (ctx) => {
    const counter = ((await ctx.storage.get<number>("counter")) ?? 0) + 1;
    await ctx.storage.set("counter", counter);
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
