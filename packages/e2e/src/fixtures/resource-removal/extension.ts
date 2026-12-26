import {
  defineCommand,
  defineExtension,
  defineMode,
  defineNavigationItem,
  definePage,
  defineResourceKind,
  defineView,
  params,
  type ResourceRef,
  resourceMenuSlotRef,
} from "@pstdio/sdk/extensions";

const mode = defineMode({ id: "documents", label: "Documents", regions: ["main", "side", "secondary"] });
const related = defineCommand({
  id: "related",
  title: "Related documents",
  run: () => [
    { resource: { type: "document", id: "deleted", label: "Deleted target" }, autoOpen: true, region: "side" },
    { resource: { type: "document", id: "kept", label: "Kept target" }, autoOpen: true, region: "secondary" },
  ],
});
const resolve = defineCommand({
  id: "resolve",
  title: "Resolve documents",
  params: { resources: params.json<ResourceRef[]>() },
  async run(ctx, args) {
    const removed = (await ctx.storage.records.get("removed"))?.value.removed;
    return (args.resources ?? [])
      .filter((resource) => resource.id !== "deleted" || !removed)
      .map((resource) => ({ resource, target: { kind: "page", page: { kind: "page", id: "document" }, resource } }));
  },
});
const kind = defineResourceKind({
  id: "document",
  label: "Document",
  resolveMany: resolve.ref,
  menuSlots: [{ id: "actions", placement: "header-overflow", label: "Document actions", access: "owner" }],
});
const remove = defineCommand({
  id: "remove",
  title: "Delete related target",
  menus: [{ slot: resourceMenuSlotRef(kind.ref, "actions"), label: "Delete related target" }],
  async run(ctx) {
    const { records } = ctx.storage;
    await records.commit({
      operationId: records.ids.create(),
      edits: [{ id: "removed", kind: "removal", replace: { removed: true } }],
    });
    await ctx.resources.removed({ type: "document", id: "deleted" });
  },
});
const view = defineView({
  id: "document",
  title: "Document",
  body: { kind: "dataTable", columns: [], query: () => ({ rows: [] }) },
});
const home = definePage({
  id: "home",
  title: "Removal home",
  path: "removal-home",
  mode: mode.ref,
  main: { kind: "view", view: view.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
const document = definePage({
  id: "document",
  title: "Removal source",
  path: "removal-source",
  parent: home.ref,
  mode: mode.ref,
  resource: { kinds: [kind.ref] },
  main: { kind: "view", view: view.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
export default defineExtension({
  storage: { kinds: { removal: {} } },
  modes: [mode],
  commands: [related, resolve, remove],
  resourceKinds: [kind],
  views: [view],
  pages: [home, document],
  navigationItems: [
    defineNavigationItem({
      id: "source",
      label: "Removal source",
      owner: mode.ref,
      action: {
        kind: "page",
        page: document.ref,
        resource: { type: "document", id: "source", label: "Removal source" },
      },
    }),
    defineNavigationItem({
      id: "home",
      label: "Removal home",
      owner: mode.ref,
      action: { kind: "page", page: home.ref },
    }),
  ],
});
