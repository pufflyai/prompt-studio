import { projectRecordId } from "@pstdio/sdk/data";
import {
  type CommandContext,
  defineCommand,
  defineExtension,
  defineNavigationItem,
  definePage,
  definePlacement,
  defineReactView,
  defineResourceKind,
  type PlacementTabPresentation,
  packageAsset,
  params,
  workbenchModes,
} from "@pstdio/sdk/extensions";

import { Live, NavigationAction, renderView, Section } from "@pstdio/sdk/extensions/components";

const note = defineResourceKind({ id: "note", label: "Note" });
const draft = defineResourceKind({ id: "note-draft", label: "Draft" });
export const notePage = { kind: "page", id: "note" } as const;
async function save(ctx: CommandContext, kind: "note" | "draft", value: { id: string; title: string; type: string }) {
  const { records } = ctx.storage;
  const id = projectRecordId(records.projectId, `${kind}/${value.id}`);
  const result = await records.commit({
    operationId: records.ids.create(),
    conditional: true,
    localGuards: [{ id, at: null }],
    edits: [{ kind, id, replace: value }],
  });
  if (result.state === "refused") throw new Error("Could not create note.");
}

export const createNote = defineCommand({
  id: "create-note",
  title: "Save note",
  params: { title: params.text({ required: true }) },
  async run(ctx, input) {
    const id = ctx.storage.records.ids.create();
    await save(ctx, "note", { id, title: input.title, type: note.id });
    const resource = { type: note.id, id, label: input.title };
    // A resource-free Main composer changes page. A draft viewer keeps its current owner.
    ctx.navigation.open({
      kind: "viewer",
      operation: "replace",
      from: ctx.resource,
      resource,
      ...(!ctx.resource ? { page: notePage } : {}),
    });
    return resource;
  },
});
const newViewer = defineCommand({
  id: "new-viewer",
  title: "New note viewer",
  async run(ctx) {
    const id = ctx.storage.records.ids.create();
    await save(ctx, "draft", { id, title: "New note", type: draft.id });
    ctx.navigation.open({
      kind: "panel",
      panel: { kind: "placement", id: "notes" },
      resource: { type: draft.id, id, label: "New note" },
      open: "pin",
    });
  },
});
const tab: PlacementTabPresentation = {
  query: (_ctx, { renderer }) => ({ label: renderer.resource?.label ?? "New note" }),
};

const readNotes = async (ctx: Pick<CommandContext, "storage">) => {
  const rows = [];
  let after: string | undefined;
  do {
    const page = await ctx.storage.records.query({ kind: "note", limit: 50, orderBy: "id", desc: true, after });
    rows.push(...page.rows);
    after = page.next ?? undefined;
  } while (after);
  return rows.flatMap((record) => {
    const value = record.value;
    if (
      !value ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      value.type !== note.id ||
      typeof value.id !== "string" ||
      typeof value.title !== "string"
    )
      return [];
    return [{ id: value.id, title: value.title }];
  });
};

const reader = defineReactView({
  id: "editor",
  title: "Note",
  entry: packageAsset("./panel-view-entry.tsx", import.meta.url),
  capabilities: ["commands.execute", "navigation.open"],
});
const editor = renderView(reader, (body) => (
  <>
    <Live>
      {async (ctx, { renderer }) => {
        const from = renderer.resource;
        const notes = await readNotes(ctx);
        return (
          <Section id="notes">
            {notes.map(({ id, title }) => (
              <NavigationAction
                key={id}
                id={id}
                label={title}
                action={{
                  kind: "viewer",
                  operation: "switch",
                  from,
                  resource: { type: note.id, id, label: title },
                  ...(!from ? { page: notePage } : {}),
                }}
              />
            ))}
          </Section>
        );
      }}
    </Live>
    {body}
  </>
));
const viewer = definePlacement({
  id: "notes",
  mode: workbenchModes.project,
  region: "side",
  tab,
  item: {
    kind: "binding",
    binding: {
      kinds: [note.ref, draft.ref],
      view: editor.ref,
      cardinality: "many",
      add: { kind: "command", target: { command: newViewer.ref } },
    },
  },
});
const home = definePage({
  id: "notes",
  title: "Notes",
  path: "notes",
  mode: workbenchModes.project,
  main: { kind: "view", presentation: "page", view: editor.ref, cardinality: "one", tab },
  panelView: viewer.ref,
  slots: [],
});
const detail = definePage({
  id: notePage.id,
  title: "Note",
  path: "note",
  parent: home.ref,
  mode: workbenchModes.project,
  resource: { kinds: [note.ref, draft.ref] },
  main: { kind: "view", presentation: "page", view: editor.ref, cardinality: "many", tab },
  panelView: viewer.ref,
  slots: [],
});
export default defineExtension({
  storage: {
    kinds: {
      note: { upgrade: { prefix: "note/" }, text: ["/title"], indexes: [{ orderBy: ["id"] }] },
      draft: { upgrade: { prefix: "draft/" }, text: ["/title"] },
    },
  },
  resourceKinds: [note, draft],
  views: [editor],
  pages: [home, detail],
  placements: [viewer],
  commands: [newViewer, createNote],
  navigationItems: [
    defineNavigationItem({
      id: "notes",
      owner: workbenchModes.project,
      label: "Notes",
      action: { kind: "page", page: home.ref, intent: "restore" },
    }),
  ],
});
