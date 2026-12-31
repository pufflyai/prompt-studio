import {
  defineCommand,
  defineExtension,
  defineStatusBarItem,
  defineView,
  type PageContribution,
  packageAsset,
  workbenchModes,
  workbenchSlots,
} from "@pstdio/sdk/extensions";

const read = defineCommand({
  id: "read",
  title: "Read counter",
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
  title: "Host page",
  body: { kind: "webview", entry: packageAsset("./view.ts", import.meta.url), capabilities: ["commands.execute"] },
});
// Browser tests load this fixture with its pinned SDK and packaged tests with the current one.
// A plain declaration works with both.
const page = {
  id: "host",
  ref: { kind: "page", id: "host" },
  path: "host",
  title: "Host page",
  mode: workbenchModes.project,
  main: { kind: "view", view: view.ref, cardinality: "one" },
  slots: [],
  panels: {},
} satisfies PageContribution;
const observer = defineView({
  id: "observer",
  title: "Counter observer",
  body: { kind: "webview", entry: packageAsset("./observer.ts", import.meta.url), capabilities: [] },
});
export default defineExtension({
  commands: [read, bump],
  views: [view, observer],
  pages: [page],
  statusBarItems: [defineStatusBarItem({ id: "observer", view: observer.ref, slot: workbenchSlots.statusBarLeading })],
});
