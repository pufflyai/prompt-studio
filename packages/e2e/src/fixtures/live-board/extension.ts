import {
  defineCommand,
  defineExtension,
  definePage,
  defineResourceKind,
  defineView,
  packageAsset,
  params,
  type ResourceRef,
  streamOf,
  workbenchModes,
} from "@pstdio/sdk/extensions";

const resolve = defineCommand({
  id: "resolve",
  title: "Resolve shared boards",
  readOnly: true,
  params: { resources: params.json<ResourceRef[]>() },
  run(ctx, { resources }) {
    return (resources ?? [])
      .filter(
        (r) =>
          r.extensionId === ctx.extensionId && r.projectId === ctx.projectId && r.type === "board" && r.id === "shared",
      )
      .map((resource) => ({ resource }));
  },
});
const authorize = defineCommand({
  id: "authorize",
  title: "Check shared board access",
  readOnly: true,
  params: {
    operation: params.text({ required: true }),
    resource: params.json(),
    participant: params.json<{ actor: { kind: string } }>(),
  },
  run: (_, input) => ({
    allowed:
      input.participant?.actor.kind === "human" && ["view", "join-presence", "broadcast"].includes(input.operation),
  }),
});
const board = defineResourceKind({
  id: "board",
  label: "Board",
  icon: "layout",
  resolveMany: resolve.ref,
  authorizeAccess: authorize.ref,
  live: {
    state: {
      x: "number",
      y: "number",
      selected: "string",
      dragging: "string",
      left: "number",
      top: "number",
      centerX: "number",
      centerY: "number",
      width: "number",
      height: "number",
    },
    events: { highlight: { id: "string" } },
  },
});
const save = defineCommand({
  id: "save",
  title: "Move card",
  params: { x: params.number({ required: true }), y: params.number({ required: true }) },
  async run(ctx, { x, y }) {
    await ctx.storage.records.commit({
      operationId: crypto.randomUUID(),
      edits: [{ recordId: ctx.storage.records.id("card"), set: { "/x": x, "/y": y } }],
    });
  },
});
const watch = defineCommand({
  id: "watch",
  title: "Watch saved card",
  stream: streamOf<{ x: number; y: number }>(),
  async run(ctx) {
    const recordId = ctx.storage.records.id("card");
    let pending = true;
    let wake = () => {};
    const changed = () => {
      pending = true;
      wake();
    };
    const observer = ctx.storage.observe(changed, { recordIds: [recordId], signal: ctx.signal });
    ctx.signal.addEventListener("abort", changed);
    try {
      while (!ctx.signal.aborted) {
        if (!pending)
          await new Promise<void>((resolve) => {
            wake = resolve;
          });
        if (ctx.signal.aborted) break;
        pending = false;
        const { value } = await ctx.storage.records.read(recordId);
        const point = value as { x?: number; y?: number } | null;
        await ctx.stream.write({ x: point?.x ?? 100, y: point?.y ?? 150 });
      }
    } finally {
      ctx.signal.removeEventListener("abort", changed);
      observer.close();
    }
  },
});
export const commands = { save, watch, resolve, authorize };
const view = defineView({
  id: "board",
  title: "Shared board",
  icon: "layout",
  body: {
    kind: "webview",
    entry: packageAsset("./src/view.tsx", import.meta.url),
    capabilities: ["commands.execute", "commands.stream", "resources.live"],
  },
});
const home = definePage({
  id: "boards",
  title: "Boards",
  path: "boards",
  mode: workbenchModes.project,
  main: { kind: "view", view: view.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
const page = definePage({
  parent: home.ref,
  id: "board",
  title: "Shared board",
  icon: "layout",
  path: "boards/shared",
  mode: workbenchModes.project,
  resource: { kinds: [board.ref] },
  main: { kind: "view", view: view.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
export default defineExtension({
  commands: Object.values(commands),
  resourceKinds: [board],
  views: [view],
  pages: [home, page],
});
