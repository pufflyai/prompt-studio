import {
  defineCommand,
  defineExtension,
  defineNavigationItem,
  definePage,
  defineResourceKind,
  defineView,
  l10n,
  packageAsset,
  params,
  type ResourceRef,
  streamOf,
  workbenchModes,
} from "@pstdio/sdk/extensions";

import { changeSchema, fields, readShapes, type Shape } from "./src/model";

const resolve = defineCommand({
  id: "resolve",
  title: l10n("board.resolve", "Resolve shared boards"),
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
  title: l10n("board.access", "Check shared board access"),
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
  title: l10n("board.save", "Save shape"),
  cli: true,
  params: { change: params.json({ required: true }) },
  async run(ctx, { change }) {
    const edit = changeSchema.parse(change);
    const { id } = edit;
    const recordId = ctx.storage.records.id("shapes");
    const current = await ctx.storage.records.read(recordId);
    if ("patch" in edit && !readShapes(current.value).some((item) => item.id === id)) throw new Error("Shape removed");
    const result = await ctx.storage.records.commit({
      operationId: ctx.storage.ids.create(),
      edits: [
        "shape" in edit && !edit.shape && id !== "start"
          ? { recordId, unset: [`/${id}`] }
          : { recordId, expectedRevision: current.revision, set: fields(edit) },
      ],
    });
    if (result.state === "refused") throw new Error(result.reason ?? "Save refused");
    return readShapes((await ctx.storage.records.read(recordId)).value);
  },
});
const watch = defineCommand({
  id: "watch",
  title: l10n("board.watch", "Watch board"),
  stream: streamOf<Shape[]>(),
  async run(ctx) {
    const recordId = ctx.storage.records.id("shapes");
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
        await ctx.stream.write(readShapes(value));
      }
    } finally {
      ctx.signal.removeEventListener("abort", changed);
      observer.close();
    }
  },
});

const view = defineView({
  id: "board",
  title: l10n("board.board", "Board"),
  icon: "layout",
  body: {
    kind: "webview",
    entry: packageAsset("./src/view.tsx", import.meta.url),
    capabilities: ["commands.execute", "commands.stream", "resources.live"],
  },
});
const home = definePage({
  id: "boards",
  title: l10n("board.boards", "Boards"),
  path: "boards",
  mode: workbenchModes.project,
  view: view.ref,
});
const page = definePage({
  parent: home.ref,
  id: "board",
  title: l10n("board.board", "Board"),
  icon: "layout",
  path: "boards/shared",
  mode: workbenchModes.project,
  resource: { kinds: [board.ref] },
  view: view.ref,
});
const open = defineCommand({
  id: "open",
  title: l10n("board.open", "Open board"),
  cli: true,
  params: {},
  async run(ctx) {
    await ctx.navigation.open({
      kind: "page",
      page: page.ref,
      resource: {
        type: board.id,
        id: "shared",
        extensionId: ctx.extensionId,
        projectId: ctx.projectId,
        label: "Board",
      },
    });
  },
});
export const commands = { open, save, watch, resolve, authorize };
export default defineExtension({
  translations: { fr: packageAsset("./l10n/fr.json", import.meta.url) },
  navigationItems: [
    defineNavigationItem({
      id: "board",
      label: l10n("board.board", "Board"),
      icon: "layout",
      owner: workbenchModes.project,
      slot: "content",
      action: { kind: "command", target: { command: open.ref } },
    }),
  ],

  commands: Object.values(commands),
  resourceKinds: [board],
  views: [view],
  pages: [home, page],
});
